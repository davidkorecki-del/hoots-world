        /* ---------- SHADOW COPY (Option B, branch-only) ----------
           Additional push only: Supabase above stays the live primary
           and is never written by this block (pullRow / bucketList here
           are READ-ONLY verification reads, the app's own normal reads).
           All shadow failures are silent and non-blocking. */
        var shadowSync = null;
        var elShadowStatus = null;
        try {
          var anchorStatus = document.getElementById("sync-status");
          if (anchorStatus && anchorStatus.parentNode) {
            elShadowStatus = document.createElement("p");
            elShadowStatus.id = "sync-shadow-status";
            elShadowStatus.className = "sync-note";
            anchorStatus.parentNode.insertBefore(elShadowStatus, anchorStatus.nextSibling);
            var btnShadow = document.createElement("button");
            btnShadow.type = "button";
            btnShadow.id = "sync-shadow-verify";
            btnShadow.textContent = "🔍 Check shadow copy";
            btnShadow.addEventListener("click", function () {
              if (!shadowSync) return;
              elShadowStatus.textContent = "🔄 Checking the shadow copy…";
              shadowSync.verify().then(function (r) {
                if (r && r.ok && r.supabase && r.cloudflare) {
                  elShadowStatus.textContent = "✅ Shadow copy matches: "
                    + r.cloudflare.counts.profiles + " profiles, "
                    + r.cloudflare.counts.items + " items, "
                    + r.cloudflare.counts.photos + " photos · fingerprint "
                    + r.cloudflare.sha256.slice(0, 16) + "…";
                }
              });
            });
            elShadowStatus.parentNode.insertBefore(btnShadow, elShadowStatus.nextSibling);
          }
        } catch (e) {}
        try {
          shadowSync = makeShadowSync({
            cf: makeCloudflareSync(CF_SHADOW_BASE),
            getCode: getCode,
            readStores: readStores,
            storesList: STORES,
            idbAll: idbAll,
            pullSupabase: pullRow,
            bucketListSupabase: bucketList,
            tombSet: tombSet,
            localTombs: localTombs,
            photoMeta: photoMeta,
            mergeFromCloud: mergeFromCloud,
            flatten: flatten,
            canon: canon,
            stateHash: stateHash,
            lsGet: lsGet,
            lsSet: lsSet,
            onStatus: function (t) { if (elShadowStatus) elShadowStatus.textContent = t; },
          });
          window.__hootShadowSyncNow = function () { return shadowSync.pushNow(false); };
          window.__hootShadowVerify = function () { return shadowSync.verify(); };
          /* Shadow push on sync events: the engine patches setItem
             AFTER this block and captures the then-current setItem —
             which is this wrapper — so the chain stays intact and the
             engine's own behaviour is unchanged. */
          var shadowOrigSet = store0.setItem;
          store0.setItem = function (k, v) {
            var r = shadowOrigSet.call(store0, k, v);
            if (SYNCED[k]) shadowSync.kick();
            return r;
          };
          /* Backstop: same local-hash idea as the engine's own poll. */
          setInterval(function () {
            if (!getCode() || !shadowSync || shadowSync.isHalted()) return;
            localHash().then(function (lh) {
              if (shadowSync.markerHash() && lh !== shadowSync.markerHash()) shadowSync.kick();
            }).catch(function () {});
          }, 15000);
          document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "hidden") shadowSync.flush();
          });
          window.addEventListener("beforeunload", function () { shadowSync.flush(); });
        } catch (e) { shadowSync = null; }
