/*-------------------------------------------------------------------
  Study detail panel

  Opens a study's full details in a side panel (full screen on phones)
  built on the native <dialog> element, which provides focus containment,
  Esc to close and an inert page behind it.

  - Previous / Next step through the studies currently shown (after filters).
  - Each open study is reflected in the URL as #study-<id>, so the address
    (including any filter choices in the query string) can be shared.
    The browser Back button closes the panel.
  - StudyDetail.renderHTML(record) returns the panel's content as HTML so
    future views (e.g. printable reports) can reuse the same layout.

  Depends on window.LitDB from database.js.
-------------------------------------------------------------------*/
(() => {
  const HASH_PREFIX = "#study-";

  let dialog = null;
  let content = null;
  let positionLabel = null;
  let statusRegion = null;
  let prevButton = null;
  let nextButton = null;

  let studyList = [];       // records the user can step through
  let currentIndex = -1;
  let returnFocusTo = null; // element to refocus when the panel closes
  let pushedHistory = false; // true when opening the panel added a history entry

  function init() {
    dialog = document.getElementById("study-detail");
    if (!dialog || !window.LitDB) return;

    content = dialog.querySelector(".study-detail__content");
    positionLabel = dialog.querySelector(".study-detail__position");
    statusRegion = dialog.querySelector(".study-detail__status");
    prevButton = dialog.querySelector("[data-study-prev]");
    nextButton = dialog.querySelector("[data-study-next]");

    dialog.querySelector("[data-study-close]")?.addEventListener("click", requestClose);
    prevButton?.addEventListener("click", () => step(-1));
    nextButton?.addEventListener("click", () => step(1));
    dialog.querySelector("[data-study-copy]")?.addEventListener("click", copyLink);

    // Esc: route through requestClose so browser history stays in step
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      requestClose();
    });

    // Click on the dimmed backdrop (outside the panel box) closes it
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) requestClose();
    });

    dialog.addEventListener("close", handleClosed);
    window.addEventListener("popstate", syncWithURL);

    // Open a study named in the URL on first load
    syncWithURL();
  }

  // Public: open the study with this internal uid; trigger regains focus on close
  function open(uid, trigger) {
    const record = window.LitDB.getRecordByUid(uid);
    if (!record) return;
    returnFocusTo = trigger || null;
    show(record, { updateURL: "push" });
  }

  function show(record, { updateURL = "none" } = {}) {
    studyList = window.LitDB.getFilteredRecords();
    currentIndex = studyList.findIndex((item) => item._uid === record._uid);
    if (currentIndex === -1) {
      // Linked study is hidden by the current filters: show it on its own
      studyList = [record];
      currentIndex = 0;
    }

    render();

    if (updateURL === "push" && !isStudyHash(location.hash)) {
      history.pushState({ study: record.studyId }, "", buildURL(record.studyId));
      pushedHistory = true;
    } else if (updateURL !== "none") {
      history.replaceState(history.state, "", buildURL(record.studyId));
    }

    if (!dialog.open) {
      dialog.showModal();
      document.body.classList.add("has-open-dialog");
    }
    focusTitle();
  }

  function render() {
    const record = studyList[currentIndex];
    content.innerHTML = renderHTML(record);
    content.scrollTop = 0;

    const total = studyList.length;
    positionLabel.textContent = total > 1 ? `${currentIndex + 1} of ${total}` : "";
    prevButton.disabled = currentIndex <= 0;
    nextButton.disabled = currentIndex >= total - 1;
    prevButton.hidden = nextButton.hidden = total <= 1;
  }

  function step(direction) {
    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= studyList.length) return;
    currentIndex = nextIndex;
    render();
    const record = studyList[currentIndex];
    history.replaceState(history.state, "", buildURL(record.studyId));
    // Keep focus on the button that was pressed; announce the new study instead
    announce(`Study ${currentIndex + 1} of ${studyList.length}: ${record.title || "Untitled"}`);
    // The card that opened the panel is no longer the one shown; return focus to the new one
    returnFocusTo = findCardButton(record._uid) || returnFocusTo;
  }

  function requestClose() {
    if (!dialog?.open) return;
    if (pushedHistory) {
      history.back(); // popstate -> syncWithURL closes the dialog
    } else {
      history.replaceState(history.state, "", buildURL(null));
      dialog.close();
    }
  }

  function handleClosed() {
    document.body.classList.remove("has-open-dialog");
    pushedHistory = false;
    const record = studyList[currentIndex];
    const target = (record && findCardButton(record._uid))
      || (returnFocusTo && document.contains(returnFocusTo) ? returnFocusTo : null)
      || document.getElementById("articles-heading");
    studyList = [];
    currentIndex = -1;
    if (target && document.contains(target)) {
      target.focus();
      target.scrollIntoView({ block: "nearest" });
    }
    returnFocusTo = null;
  }

  // Keeps the panel in step with the URL (first load, Back/Forward buttons)
  function syncWithURL() {
    const studyId = getStudyIdFromHash(location.hash);
    if (studyId) {
      const record = window.LitDB.getRecordByStudyId(studyId);
      if (record) {
        show(record, { updateURL: "none" });
        return;
      }
    }
    if (dialog?.open) {
      pushedHistory = false;
      dialog.close();
    }
  }

  function renderHTML(record) {
    const db = window.LitDB;
    const esc = db.escapeHTML;

    const byline = db.createBylineHTML(record);
    const badge = db.createBadgeHTML(record, { variant: "full" });
    const access = db.createAccessLinkHTML(record);

    const detailItems = [
      db.createDetailTextSection("Abstract", record.abstract),
      ...db.getInfoKeys()
        .filter((key) => !db.isInfoFieldMerged(key, record))
        .map((key) =>
          db.createDetailTextSection(db.getInfoLabel(key), record[key], db.getInfoFieldConfig(key), record)
        )
    ].filter(Boolean).join("");

    // Study characteristics grouped by filter category (Diagnosis, Study Type, ...)
    const characteristics = db.getFilterKeys()
      .map((key) => {
        const values = db.getItemValues(record[key]).map(db.getDisplayTagValue).filter(Boolean);
        if (values.length === 0) return "";
        return `
          <div class="detail-item">
            <dt class="detail-heading">${esc(db.getFilterLabel(key))}</dt>
            <dd class="detail-value"><ul class="tag-container">${values
              .map((value) => `<li class="tag">${esc(value)}</li>`)
              .join("")}</ul></dd>
          </div>`;
      })
      .join("");

    return `
      <article class="study-detail__article">
        ${byline ? `<p class="card-meta study-detail__byline">${byline}</p>` : ""}
        <h2 class="study-detail__title" id="study-detail-title" tabindex="-1">${esc(record.title || "Untitled Paper")}</h2>
        ${badge || access ? `<div class="study-detail__actions">${badge}${access}</div>` : ""}
        ${detailItems ? `<dl class="detail-list">${detailItems}</dl>` : ""}
        ${characteristics ? `
          <h3 class="study-detail__section-heading">Study characteristics</h3>
          <dl class="detail-list study-detail__characteristics">${characteristics}</dl>` : ""}
      </article>
    `;
  }

  async function copyLink() {
    const ok = await copyText(location.href);
    announce(ok ? "Link to this study copied" : "Couldn't copy the link. Copy it from the address bar instead.");
  }

  function focusTitle() {
    requestAnimationFrame(() => {
      dialog.querySelector("#study-detail-title")?.focus();
    });
  }

  function announce(message) {
    if (!statusRegion) return;
    statusRegion.textContent = "";
    // A fresh text node makes screen readers announce repeated messages
    setTimeout(() => { statusRegion.textContent = message; }, 50);
  }

  function findCardButton(uid) {
    return document.querySelector(`.database-card[data-uid="${uid}"] .card-toggle`);
  }

  function isStudyHash(hash) {
    return typeof hash === "string" && hash.startsWith(HASH_PREFIX);
  }

  function getStudyIdFromHash(hash) {
    return isStudyHash(hash) ? decodeURIComponent(hash.slice(HASH_PREFIX.length)) : null;
  }

  // Current path + query string (filters), with or without a study hash
  function buildURL(studyId) {
    const hash = studyId ? `${HASH_PREFIX}${encodeURIComponent(studyId)}` : "";
    return `${location.pathname}${location.search}${hash}`;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      return false;
    }
  }

  window.StudyDetail = { open, renderHTML, copyText };

  document.addEventListener("litdb:ready", init);
})();
