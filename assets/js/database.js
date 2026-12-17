const defaultConfig = {
  site: {
    pageTitle: "Medical Specialty Camp Literature Database",
    pageSubtitle: "Discover research and insights from medical specialty camps.",
    heroHeading: "Medical Specialty Camp Literature Database",
    submitButtonText: "Submit an Article",
    submitButtonLink: "https://forms.gle/42GckNJQ4EVMdHDr7"
  },
  filters: {
    filter1: { label: "filter1" },
    filter2: { label: "filter2" },
    filter3: { label: "filter3" },
    decadePublished: { label: "Decade Published" }
  },
  infoFields: {
    info1: { label: "info1" },
    info2: { label: "info2" },
    info3: { label: "info3" }
  },
  branding: {
    favicon: "assets/uploads/signpost-2.svg"
  },
  colors: {
    primaryAccent: "#8F250C",
    secondaryAccent: "#EF8A17"
  }
};

let FILTER_KEYS = Object.keys(defaultConfig.filters || {});
// Detail fields shown when a card is expanded. Resolved at load time from
// config.json "infoFields" (or, if that section is absent, from the CSV's infoN columns).
let INFO_KEYS = Object.keys(defaultConfig.infoFields || {});

const COLOR_VARIABLE_MAP = {
  primaryAccent: "--color-primary-accent",
  secondaryAccent: "--color-secondary-accent"
};

let appConfig = cloneObject(defaultConfig);
let configuredFilters = {};
let hasExplicitFilterConfig = false;
let configuredInfoFields = {};
let hasExplicitInfoConfig = false;
let database = [];
let activeFilters = {};
let filterVisibility = {};
let filterLabels = {};
let infoLabels = {};
let venueOptions = [];
let activeVenues = new Set();
const VENUE_FILTER_KEY = "venueFilter";
const VENUE_FILTER_LABEL = "Venues";
const DECADE_FILTER_KEY = "decadePublished";

// Optional TRUE/FALSE "badge" column, configured by the "badge" section of config.json.
// Badged articles show a labelled pill on their card, and (unless "filter": false)
// a Yes/No filter group is added. Its Yes/No values are not repeated as card tags.
const BADGE_COLUMN = "badge";
const BADGE_FILTER_KEY = "badgeFilter";
let badgeSettings = null;

const debouncedUpdateFilterCounts = debounce(updateFilterCounts, 100);

const TAG_PREFIX_REGEX = /^(?:\[[^\]]+\]\s*)+/i;

// Below this width the filter panel starts collapsed so articles are visible first.
const MOBILE_FILTERS_QUERY = "(max-width: 900px)";

function getDisplayTagValue(value) {
  if (typeof value !== "string") return "";
  const cleaned = value.replace(TAG_PREFIX_REGEX, "").trim();
  return cleaned;
}

document.addEventListener("DOMContentLoaded", async () => {
  await loadConfig();

  const { records, filters, hasBadgeColumn } = await loadDatabase();

  badgeSettings = hasBadgeColumn ? resolveBadgeSettings(appConfig) : null;

  FILTER_KEYS = resolveFilterKeys(filters);
  if (badgeSettings?.filter) {
    FILTER_KEYS.push(BADGE_FILTER_KEY);
  }
  filterLabels = buildFilterLabels(appConfig, FILTER_KEYS);
  if (badgeSettings?.filter) {
    filterLabels[BADGE_FILTER_KEY] = badgeSettings.filterLabel;
  }
  infoLabels = buildInfoLabels(appConfig);

  activeFilters = createEmptyFilterState();
  filterVisibility = createDefaultFilterVisibility();
  filterVisibility[VENUE_FILTER_KEY] = true;

  renderFilterPanels(FILTER_KEYS, filterLabels);
  applyConfig(appConfig, filterLabels);
  database = ensureRecordsIncludeFilters(records, FILTER_KEYS);
  database = appendDecadeFilters(database);
  database = appendBadgeFilter(database);
  // _uid: position in the CSV (internal). studyId: the CSV "id" column, used in study links
  // (#study-12) so links keep working when rows are re-sorted; falls back to row number.
  database = database.map((record, index) => ({
    ...record,
    _uid: index,
    studyId: (record.id || "").trim() || String(index + 1)
  }));
  database.sort(compareRecords);

  generateFilters(database, filterLabels);
  if (isVenueFilterEnabled()) {
    initializeVenueFilters(database);
  }
  applyFiltersFromURL();
  renderCards(database);
  updateFilterCounts();

  setupResetButton();
  setupShareViewButton();
  setupActiveFilterChips();
  setupStickyOffset();
  setupFilterToggle();
  setupFilterScrollHints();
  setupBackToFilters();

  document.dispatchEvent(new CustomEvent("litdb:ready"));
});

function createEmptyFilterState() {
  return FILTER_KEYS.reduce((acc, key) => {
    acc[key] = [];
    return acc;
  }, {});
}

function createDefaultFilterVisibility() {
  return FILTER_KEYS.reduce((acc, key) => {
    acc[key] = true;
    return acc;
  }, {});
}

async function loadDatabase() {
  try {
    const response = await fetch("assets/database.csv", { cache: "no-store" });
    if (!response.ok) throw new Error("Network response was not ok");
    const text = await response.text();
    const utf8decoder = new TextDecoder("utf-8");
    const decodedText = utf8decoder.decode(new TextEncoder().encode(text));
    const rows = splitCSVRows(decodedText);

    if (rows.length === 0) {
      return { records: [], filters: [] };
    }

    const headerRow = parseCSVRow(rows[0]);
    const headerMap = buildHeaderMap(headerRow);
    const csvFilterKeys = extractFilterKeys(headerMap);
    INFO_KEYS = resolveInfoKeys(headerMap);

    const parsed = rows
      .slice(1)
      .map((row) => {
        const columns = parseCSVRow(row);
        if (columns.length === 0 || columns.every((value) => value.trim().length === 0)) {
          return null;
        }

        const record = {
          id: getColumnValue(columns, headerMap, "id"),
          title: decodeEntities(getColumnValue(columns, headerMap, "title")),
          authors_abbrev: decodeEntities(getColumnValue(columns, headerMap, "authors_abbrev")),
          year: decodeEntities(getColumnValue(columns, headerMap, "year")),
          venue: decodeEntities(getColumnValue(columns, headerMap, "venue")),
          abstract: decodeEntities(getColumnValue(columns, headerMap, "abstract")),
          doi_link: getColumnValue(columns, headerMap, "doi_link"),
          badge: parseBooleanCell(getColumnValue(columns, headerMap, BADGE_COLUMN))
        };

        csvFilterKeys.forEach((key) => {
          record[key] = applyValueSuffix(key, decodeEntities(getColumnValue(columns, headerMap, key)));
        });

        INFO_KEYS.forEach((key) => {
          record[key] = decodeEntities(getColumnValue(columns, headerMap, key));
        });

        return record;
      })
      .filter((item) => item !== null);

    const hasBadgeColumn = Object.prototype.hasOwnProperty.call(headerMap, BADGE_COLUMN);
    return { records: parsed, filters: csvFilterKeys, hasBadgeColumn };
  } catch (error) {
    showErrorMessage();
    console.error("Failed to load database:", error);
    return { records: [], filters: [] };
  }
}

/*
  A filter in config.json can set "valueSuffix" (e.g. " days") to add a unit to
  its numeric values, so the CSV can hold just "7" or "8-10". Only values that
  start with a digit get it, so entries like "Varied" or "N/A" are left alone.
*/
function applyValueSuffix(key, rawValue) {
  const suffix = appConfig?.filters?.[key]?.valueSuffix;
  if (typeof suffix !== "string" || suffix.length === 0 || !rawValue) return rawValue;
  return rawValue
    .split(";")
    .map((value) => {
      const trimmed = value.trim();
      if (!/^\d/.test(trimmed)) return trimmed;
      if (trimmed.toLowerCase().endsWith(suffix.trim().toLowerCase())) return trimmed;
      return trimmed + suffix;
    })
    .join("; ");
}

function showErrorMessage() {
  const container = document.getElementById("database-cards");
  if (container) {
    container.innerHTML = '<div class="error-message" role="alert">Couldn’t load data. Please try again later.</div>';
  }
  updateArticlesCount(0);
}

function splitCSVRows(text) {
  if (typeof text !== "string" || text.length === 0) {
    return [];
  }

  const rows = [];
  let current = "";
  let insideQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === '"') {
      if (insideQuotes && text[i + 1] === '"') {
        current += '""';
        i++;
        continue;
      }

      insideQuotes = !insideQuotes;
      current += char;
      continue;
    }

    if (!insideQuotes && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[i + 1] === "\n") {
        i++;
      }

      if (current.trim().length > 0) {
        rows.push(current);
      }
      current = "";
      continue;
    }

    current += char;
  }

  if (current.trim().length > 0) {
    rows.push(current);
  }

  return rows;
}

function parseCSVRow(row) {
  const result = [];
  let current = "";
  let insideQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const char = row[i];

    if (char === '"' && row[i + 1] === '"') {
      current += '"';
      i++;
    } else if (char === '"') {
      insideQuotes = !insideQuotes;
    } else if (char === "," && !insideQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  result.push(current.trim());
  return result;
}

function buildHeaderMap(headers = []) {
  return headers.reduce((map, header, index) => {
    const trimmed = typeof header === "string" ? header.trim() : "";
    if (trimmed.length > 0) {
      map[trimmed] = index;
    }
    return map;
  }, {});
}

function getColumnValue(columns, headerMap, key) {
  if (!key || !headerMap || !Object.prototype.hasOwnProperty.call(headerMap, key)) {
    return "";
  }

  const index = headerMap[key];
  if (index === undefined || index === null) {
    return "";
  }

  return columns[index]?.trim() || "";
}

function extractFilterKeys(headerMap) {
  if (!headerMap) return [];
  const keys = Object.keys(headerMap).filter((key) => isFilterKey(key));
  return sortFilterKeys(keys);
}

function mergeFilterKeys(configKeys = [], csvKeys = []) {
  const merged = [];
  const seen = new Set();

  const addKey = (key) => {
    if (typeof key !== "string") return;
    const trimmed = key.trim();
    if (trimmed.length === 0) return;
    const normalized = trimmed.toLowerCase();
    if (seen.has(normalized)) return;
    seen.add(normalized);
    merged.push(trimmed);
  };

  configKeys.forEach(addKey);

  sortFilterKeys(csvKeys).forEach((key) => {
    if (!isFilterKey(key)) return;
    addKey(key);
  });

  if (merged.length === 0) {
    Object.keys(defaultConfig.filters || {}).forEach(addKey);
  }

  return merged;
}

function resolveFilterKeys(csvKeys = []) {
  if (hasExplicitFilterConfig) {
    return getConfiguredFilterKeys(configuredFilters);
  }

  const mergedKeys = mergeFilterKeys(Object.keys(appConfig?.filters || {}), csvKeys);
  if (!mergedKeys.includes(DECADE_FILTER_KEY)) {
    mergedKeys.push(DECADE_FILTER_KEY);
  }

  return mergedKeys;
}

function getConfiguredFilterKeys(filtersConfig) {
  if (!isObject(filtersConfig)) return [];

  return Object.entries(filtersConfig)
    .filter(([key, config]) => isFilterKey(key) && isFilterConfigEnabled(config))
    .map(([key]) => key.trim());
}

function isFilterConfigEnabled(config) {
  if (config === false) return false;
  if (!isObject(config)) return true;
  return config.visible !== false && config.enabled !== false;
}

function ensureRecordsIncludeFilters(records, filterKeys) {
  if (!Array.isArray(records)) return [];
  const keysToUse = Array.isArray(filterKeys) ? filterKeys : [];
  return records.map((record) => {
    const normalized = { ...record };
    keysToUse.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(normalized, key)) {
        normalized[key] = "";
      }
    });
    return normalized;
  });
}

function appendDecadeFilters(records) {
  if (!Array.isArray(records)) return [];
  return records.map((record) => {
    const decades = deriveDecadesFromYear(record.year);
    const decadeValue = decades.length > 0 ? decades.join(";") : "";
    return {
      ...record,
      [DECADE_FILTER_KEY]: decadeValue
    };
  });
}

// Reads a yes/no spreadsheet cell. Returns false for FALSE/NO/N/0, null when blank
// (a blank cell counts as "not yet coded", not as "no"), and true for anything else.
function parseBooleanCell(value) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "") return null;
  if (["false", "no", "n", "0"].includes(normalized)) return false;
  // Any other filled-in cell counts as yes: TRUE/YES/X, or a code such as "SFCN"
  return true;
}

function resolveBadgeSettings(config) {
  const badgeConfig = config?.badge;
  if (!isObject(badgeConfig) || badgeConfig.enabled === false) return null;

  const text = (value, fallback) =>
    typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;

  const label = text(badgeConfig.label, "Badge");
  return {
    label,
    description: text(badgeConfig.description, ""),
    filter: badgeConfig.filter !== false,
    filterLabel: text(badgeConfig.filterLabel, label),
    yesOption: text(badgeConfig.yesOption, "Yes"),
    noOption: text(badgeConfig.noOption, "No"),
    icon: text(badgeConfig.icon, ""),
    iconOnly: badgeConfig.iconOnly === true
  };
}

function appendBadgeFilter(records) {
  if (!badgeSettings?.filter || !Array.isArray(records)) return records;
  return records.map((record) => ({
    ...record,
    [BADGE_FILTER_KEY]:
      record.badge === true ? badgeSettings.yesOption
        : record.badge === false ? badgeSettings.noOption
        : ""
  }));
}

function deriveDecadesFromYear(yearValue) {
  const raw = typeof yearValue === "string" || typeof yearValue === "number" ? String(yearValue) : "";
  if (raw.trim().length === 0) return [];
  const matches = raw.match(/\d{4}/g);
  if (!matches) return [];

  const decades = new Set();
  matches.forEach((match) => {
    const numericYear = parseInt(match, 10);
    if (!Number.isFinite(numericYear)) return;
    if (numericYear < 1000) return;
    const decadeStart = Math.floor(numericYear / 10) * 10;
    decades.add(`${decadeStart}s`);
  });

  return Array.from(decades).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
}

function sortFilterKeys(keys = []) {
  return keys
    .filter((key) => typeof key === "string")
    .map((key) => key.trim())
    .filter((key) => key.length > 0)
    .sort((a, b) => {
      const indexA = getFilterIndex(a);
      const indexB = getFilterIndex(b);
      if (indexA !== indexB) {
        return indexA - indexB;
      }
      return a.localeCompare(b);
    });
}

function getFilterIndex(key) {
  const match = key && key.match(/\d+/);
  return match ? parseInt(match[0], 10) : Number.MAX_SAFE_INTEGER;
}

function isFilterKey(key) {
  return typeof key === "string" && /^filter\d+$/i.test(key.trim());
}

function isInfoKey(key) {
  return typeof key === "string" && /^info\d+$/i.test(key.trim());
}

// config.json "infoFields" decides which detail fields appear and in what order
// (info1, info2, ...). Without that section, every infoN column in the CSV is shown.
function resolveInfoKeys(headerMap) {
  const source = hasExplicitInfoConfig
    ? Object.entries(configuredInfoFields)
        .filter(([, config]) => isFilterConfigEnabled(config))
        .map(([key]) => key)
    : Object.keys(headerMap || {});

  return sortFilterKeys(source.filter(isInfoKey));
}

function getDefaultFilterLabel(key, index) {
  const match = typeof key === "string" ? key.match(/\d+/) : null;
  if (match) {
    return `Filter ${parseInt(match[0], 10)}`;
  }
  return `Filter ${index + 1}`;
}

function renderFilterPanels(filterKeys, labels) {
  const filtersContainer = document.querySelector(".filters");
  if (!filtersContainer) return;

  let toggleList = filtersContainer.querySelector(".filter-toggle-list");
  if (!toggleList) {
    toggleList = document.createElement("div");
    toggleList.className = "filter-toggle-list";
    filtersContainer.appendChild(toggleList);
  }
  if (!toggleList.hasAttribute("role")) {
    toggleList.setAttribute("role", "group");
    toggleList.setAttribute("aria-label", "Show or hide filter categories");
  }

  let cardGrid = filtersContainer.querySelector(".filter-card-grid");
  if (!cardGrid) {
    cardGrid = document.createElement("div");
    cardGrid.className = "filter-card-grid";
    filtersContainer.appendChild(cardGrid);
  }

  toggleList.innerHTML = "";
  cardGrid.innerHTML = "";

  const showToggles = areFilterTogglesEnabled();
  toggleList.hidden = !showToggles;
  filtersContainer.classList.toggle("filters--no-toggles", !showToggles);

  filterKeys.forEach((key, index) => {
    if (typeof filterVisibility[key] === "undefined") {
      filterVisibility[key] = true;
    }
    const displayLabel = labels[key] || getDefaultFilterLabel(key, index);
    createFilterPanel({
      key,
      label: displayLabel,
      optionsId: `${key}-filters`,
      toggleList,
      cardGrid,
      isConfigLabel: true
    });
  });

  if (isVenueFilterEnabled()) {
    renderVenueFilterPanel(toggleList, cardGrid);
  }
}

// The on/off switch beside each filter category can be removed with
// "filterToggles": false in config.json; every filter group is then always available.
function areFilterTogglesEnabled() {
  return appConfig?.filterToggles !== false;
}

// The built-in Venues (journal) filter can be turned off in config.json with
// "venueFilter": { "enabled": false }. Journal names still appear on the cards.
function isVenueFilterEnabled() {
  const setting = appConfig?.venueFilter;
  if (setting === false) return false;
  return !(isObject(setting) && setting.enabled === false);
}

function renderVenueFilterPanel(toggleList, cardGrid) {
  if (!toggleList || !cardGrid) return;

  if (typeof filterVisibility[VENUE_FILTER_KEY] === "undefined") {
    filterVisibility[VENUE_FILTER_KEY] = false;
  }

  createFilterPanel({
    key: VENUE_FILTER_KEY,
    label: VENUE_FILTER_LABEL,
    optionsId: "venue-filter-options",
    toggleList,
    cardGrid,
    extraCardClass: "venue-filter-card"
  });
}

// Builds one on/off switch (in the toggle list) and its matching filter card.
// The switch is a native checkbox with role="switch", labelled by the row text.
// The card is a labelled group so screen readers announce the category with each option.
function createFilterPanel({ key, label, optionsId, toggleList, cardGrid, extraCardClass = "", isConfigLabel = false }) {
  if (getFilterLayout() === "dropdowns") {
    createFilterDropdown({ key, label, optionsId, cardGrid, extraCardClass, isConfigLabel });
    return;
  }

  const headingId = `${optionsId}-heading`;

  const toggleRow = document.createElement("label");
  toggleRow.className = "filter-toggle-row";
  toggleRow.dataset.filterToggleRow = key;

  const nameSpan = document.createElement("span");
  nameSpan.className = "filter-toggle-name";
  if (isConfigLabel) nameSpan.setAttribute("data-config-filter", key);
  nameSpan.textContent = label;

  const switchWrap = document.createElement("span");
  switchWrap.className = "filter-toggle";

  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.checked = Boolean(filterVisibility[key]);
  toggle.dataset.filterToggle = key;
  toggle.setAttribute("aria-controls", `filter-card-${key}`);

  const slider = document.createElement("span");
  slider.className = "filter-toggle-slider";
  slider.setAttribute("aria-hidden", "true");

  switchWrap.appendChild(toggle);
  switchWrap.appendChild(slider);
  toggleRow.appendChild(nameSpan);
  toggleRow.appendChild(switchWrap);
  if (areFilterTogglesEnabled()) {
    toggleList.appendChild(toggleRow);
  }

  const card = document.createElement("div");
  card.className = `filter-group filter-card ${extraCardClass}`.trim();
  card.id = `filter-card-${key}`;
  card.dataset.filterGroup = key;
  card.setAttribute("role", "group");
  card.setAttribute("aria-labelledby", headingId);

  const heading = document.createElement("h3");
  heading.className = "filter-card-title";
  heading.id = headingId;
  if (isConfigLabel) heading.setAttribute("data-config-filter", key);
  heading.textContent = label;

  const options = document.createElement("div");
  options.className = "filter-options";
  options.id = optionsId;

  card.appendChild(heading);
  card.appendChild(options);
  cardGrid.appendChild(card);

  setFilterGroupState(key, toggle.checked);

  toggle.addEventListener("change", (event) => {
    handleFilterGroupToggle(key, event.target.checked);
  });
}

/*-------------------------------------------------------------------
  # DROPDOWN FILTER LAYOUT  ("filterLayout": "dropdowns" in config.json)
  Each filter is a pill button that discloses a popover of checkboxes
  (WAI-ARIA disclosure pattern: button + aria-expanded + aria-controls).
  The popover reuses the same .filter-options list as the panel layout,
  so option generation, counts and URL syncing work unchanged.
  Closes on Esc (focus returns to the pill), outside click, or tabbing away.
-------------------------------------------------------------------*/
function getFilterLayout() {
  return appConfig?.filterLayout === "dropdowns" ? "dropdowns" : "panels";
}

function createFilterDropdown({ key, label, optionsId, cardGrid, extraCardClass = "", isConfigLabel = false }) {
  cardGrid.classList.add("filter-dropdowns");
  cardGrid.closest(".filters")?.classList.add("filters--dropdowns");

  const buttonId = `${optionsId}-button`;
  const popoverId = `${optionsId}-popover`;

  const wrapper = document.createElement("div");
  // keeps "filter-group" so generateFilters/setFilterGroupState find it
  wrapper.className = `filter-group filter-dropdown ${extraCardClass}`.trim();
  wrapper.dataset.filterGroup = key;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "filter-pill";
  button.id = buttonId;
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", popoverId);
  button.innerHTML = `
    <span class="filter-pill__label"${isConfigLabel ? ` data-config-filter="${escapeHTML(key)}"` : ""}>${escapeHTML(label)}</span>
    <span class="filter-pill__count" data-filter-count="${escapeHTML(key)}" hidden></span>
    <i class="bi bi-chevron-down filter-pill__chevron" aria-hidden="true"></i>`;

  const popover = document.createElement("div");
  popover.className = "filter-popover";
  popover.id = popoverId;
  popover.hidden = true;
  popover.setAttribute("role", "group");
  popover.setAttribute("aria-labelledby", buttonId);

  const options = document.createElement("div");
  options.className = "filter-options";
  options.id = optionsId;

  popover.appendChild(options);
  wrapper.appendChild(button);
  wrapper.appendChild(popover);
  cardGrid.appendChild(wrapper);

  button.addEventListener("click", () => {
    setDropdownOpen(wrapper, button.getAttribute("aria-expanded") !== "true");
  });

  wrapper.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && button.getAttribute("aria-expanded") === "true") {
      event.stopPropagation();
      setDropdownOpen(wrapper, false);
      button.focus();
    }
  });

  // Tabbing out of the pill + popover closes it
  wrapper.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !wrapper.contains(event.relatedTarget)) {
      setDropdownOpen(wrapper, false);
    }
  });

  setupDropdownOutsideClick();
}

function setDropdownOpen(wrapper, open) {
  if (open) {
    // only one dropdown open at a time
    document.querySelectorAll(".filter-dropdown.is-open").forEach((other) => {
      if (other !== wrapper) setDropdownOpen(other, false);
    });
  }

  const button = wrapper.querySelector(".filter-pill");
  const popover = wrapper.querySelector(".filter-popover");
  if (!button || !popover) return;

  button.setAttribute("aria-expanded", String(open));
  popover.hidden = !open;
  wrapper.classList.toggle("is-open", open);

  if (open) {
    popover.classList.remove("filter-popover--align-right");
    popover.style.left = "";
    popover.style.width = "";

    if (window.matchMedia("(max-width: 600px)").matches) {
      // Phones: the pills sit in one swipeable row and CSS opens the popover under
      // that row at full width; make sure the pill that opened it is fully in view
      button.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (popover.getBoundingClientRect().right > window.innerWidth - 8) {
      // Keep the popover inside the window: align it to the pill's right edge instead
      popover.classList.add("filter-popover--align-right");
    }
  }
}

/*
  Phones show the filter pills as one swipeable row. These classes fade the
  row's edges only while there are more pills to scroll to on that side.
*/
function setupFilterScrollHints() {
  const row = document.querySelector(".filter-card-grid.filter-dropdowns");
  if (!row) return;
  const update = () => {
    const maxScroll = row.scrollWidth - row.clientWidth;
    row.classList.toggle("can-scroll-start", row.scrollLeft > 2);
    row.classList.toggle("can-scroll-end", row.scrollLeft < maxScroll - 2);
  };
  row.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(row);
  update();
}

function setupDropdownOutsideClick() {
  if (setupDropdownOutsideClick.done) return;
  setupDropdownOutsideClick.done = true;
  document.addEventListener("click", (event) => {
    document.querySelectorAll(".filter-dropdown.is-open").forEach((wrapper) => {
      if (!wrapper.contains(event.target)) setDropdownOpen(wrapper, false);
    });
  });
}

// "Diagnosis (2)" on each pill
function updateFilterPillCounts() {
  document.querySelectorAll("[data-filter-count]").forEach((badge) => {
    const key = badge.dataset.filterCount;
    const count = (activeFilters[key] || []).length;
    badge.hidden = count === 0;
    badge.innerHTML = count > 0 ? `${count}<span class="visually-hidden"> selected</span>` : "";
    badge.closest(".filter-dropdown")?.classList.toggle("has-selection", count > 0);
  });
}

/*-------------------------------------------------------------------
  # ACTIVE FILTER CHIPS
  "Diagnosis: cancer ✕" buttons under the article count, so anyone (including
  someone opening a shared link) can see and remove what is filtering the list.
-------------------------------------------------------------------*/
function renderActiveFilters() {
  updateFilterPillCounts();

  const container = document.getElementById("active-filters");
  if (!container) return;

  const chips = [];
  FILTER_KEYS.forEach((key) => {
    (activeFilters[key] || []).forEach((value) => {
      const label = filterLabels[key] || key;
      const display = getDisplayTagValue(value) || value;
      chips.push(`
        <li>
          <button type="button" class="active-filter-chip" data-filter-key="${escapeHTML(key)}" data-filter-value="${escapeHTML(value)}"
            aria-label="Remove filter ${escapeHTML(label)}: ${escapeHTML(display)}">
            <span class="active-filter-chip__label">${escapeHTML(label)}:</span> ${escapeHTML(display)}
            <i class="bi bi-x-lg" aria-hidden="true"></i>
          </button>
        </li>`);
    });
  });

  container.hidden = chips.length === 0;
  container.innerHTML = chips.length
    ? `<ul class="active-filters__list" aria-label="Active filters">${chips.join("")}</ul>
       ${chips.length > 1 ? '<button type="button" class="link-button active-filters__clear">Clear all</button>' : ""}`
    : "";
}

function setupActiveFilterChips() {
  const container = document.getElementById("active-filters");
  if (!container) return;

  container.addEventListener("click", (event) => {
    if (event.target.closest(".active-filters__clear")) {
      document.getElementById("reset-filters")?.click();
      document.getElementById("articles-heading")?.focus();
      return;
    }

    const chip = event.target.closest(".active-filter-chip");
    if (!chip) return;
    const { filterKey: key, filterValue: value } = chip.dataset;

    // Where focus goes after this chip disappears: the next chip, else the previous, else the heading
    const allChips = Array.from(container.querySelectorAll(".active-filter-chip"));
    const index = allChips.indexOf(chip);
    const neighbour = allChips[index + 1] || allChips[index - 1];
    const neighbourKey = neighbour ? [neighbour.dataset.filterKey, neighbour.dataset.filterValue] : null;

    const checkbox = Array.from(document.querySelectorAll(`#${CSS.escape(key)}-filters input[type='checkbox']`))
      .find((input) => input.value === value);
    if (checkbox) checkbox.checked = false;
    handleFilterChange(key, value);

    const next = neighbourKey
      ? Array.from(container.querySelectorAll(".active-filter-chip"))
          .find((el) => el.dataset.filterKey === neighbourKey[0] && el.dataset.filterValue === neighbourKey[1])
      : null;
    (next || document.getElementById("articles-heading"))?.focus();
  });
}

// When the filter bar is pinned, publish its height so the page scrolls focused or
// linked content clear of it (scroll-padding-top in CSS; WCAG 2.4.11).
function setupStickyOffset() {
  const bar = document.querySelector(".filters-section");
  if (!bar || typeof ResizeObserver === "undefined") return;
  const update = () => {
    const isSticky = window.getComputedStyle(bar).position === "sticky";
    const height = isSticky ? Math.ceil(bar.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--sticky-offset", `${height}px`);
    updateStuck();
  };
  // .is-stuck while pinned to the top, so the bar only gets a background when
  // content is actually scrolling underneath it
  const updateStuck = () => {
    const isSticky = window.getComputedStyle(bar).position === "sticky";
    bar.classList.toggle("is-stuck", isSticky && bar.getBoundingClientRect().top <= 0 && window.scrollY > 0);
  };
  new ResizeObserver(update).observe(bar);
  window.addEventListener("resize", update);
  window.addEventListener("scroll", updateStuck, { passive: true });
  update();
}

function generateFilters(data, labels) {
  FILTER_KEYS.forEach((key) => {
    const container = document.getElementById(`${key}-filters`);
    if (!container) return;
    const group = container.closest(".filter-group");

    container.innerHTML = "";
    const counts = {};

    data.forEach((item) => {
      getItemValues(item[key]).forEach((value) => {
        counts[value] = (counts[value] || 0) + 1;
      });
    });

    const sortedValues = key === BADGE_FILTER_KEY
      ? [badgeSettings.yesOption, badgeSettings.noOption].filter((value) => counts[value])
      : Object.keys(counts).sort(getFilterValueComparator(key));

    if (sortedValues.length === 0) {
      group?.classList.add("filter-group--empty");
      return;
    }

    group?.classList.remove("filter-group--empty");

    sortedValues.forEach((value) => {
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = value;
      const checkboxId = `${key}-${value.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
      checkbox.id = checkboxId;
      const displayValue = getDisplayTagValue(value);
      checkbox.disabled = !filterVisibility[key];
      checkbox.addEventListener("change", () => {
        handleFilterChange(key, value);
      });

      const label = document.createElement("label");
      label.htmlFor = checkbox.id;
      label.appendChild(checkbox);

      const textSpan = document.createElement("span");
      textSpan.className = "filter-option-text";
      textSpan.textContent = displayValue || value;
      label.appendChild(textSpan);

      const countSpan = document.createElement("span");
      countSpan.className = "filter-count";
      countSpan.textContent = `[${counts[value]}]`;
      label.appendChild(countSpan);

      container.appendChild(label);
    });

  });
}

function handleFilterChange(key, value) {
  const selections = activeFilters[key];
  const index = selections.indexOf(value);
  if (index > -1) {
    selections.splice(index, 1);
  } else {
    selections.push(value);
  }

  syncURLWithFilters();
  renderCards(database);
  debouncedUpdateFilterCounts();
}

/*-------------------------------------------------------------------
  # SHAREABLE VIEWS
  Filter choices live in the URL query string with readable names, e.g.
    ?diagnosis=cancer&diagnosis=diabetes&days=7+days
  so a copied link reproduces the same set of studies. Each filter's name
  in the URL is its "param" in config.json, or else its label as a slug.
  The open study (study-detail.js) is kept separately in the #hash.
-------------------------------------------------------------------*/
function getFilterParamName(key) {
  const configured = appConfig?.filters?.[key]?.param;
  if (typeof configured === "string" && configured.trim()) return configured.trim();
  const slug = String(filterLabels[key] || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || key;
}

// Applies filter choices from the URL. Values that no longer exist in the data
// (e.g. a renamed tag in an old link) are ignored.
function applyFiltersFromURL() {
  const params = new URLSearchParams(window.location.search);
  FILTER_KEYS.forEach((key) => {
    const requested = params.getAll(getFilterParamName(key));
    if (requested.length === 0) return;
    const container = document.getElementById(`${key}-filters`);
    if (!container) return;

    container.querySelectorAll("input[type='checkbox']").forEach((checkbox) => {
      if (requested.includes(checkbox.value)) {
        checkbox.checked = true;
        if (!activeFilters[key].includes(checkbox.value)) {
          activeFilters[key].push(checkbox.value);
        }
      }
    });
  });
}

// Rewrites the query string to match the current filters, keeping the #study hash and
// any unrelated parameters. replaceState: filter clicks don't pile up in Back history.
function syncURLWithFilters() {
  const params = new URLSearchParams(window.location.search);
  FILTER_KEYS.forEach((key) => {
    const name = getFilterParamName(key);
    params.delete(name);
    (activeFilters[key] || []).forEach((value) => params.append(name, value));
  });
  const query = params.toString();
  const url = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  history.replaceState(history.state, "", url);
}

function setupShareViewButton() {
  const button = document.getElementById("copy-view-link");
  const status = document.getElementById("share-status");
  if (!button) return;

  button.addEventListener("click", async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(window.location.href);
      copied = true;
    } catch (error) {
      copied = false;
    }
    if (status) {
      status.textContent = copied
        ? "Link copied. Anyone who opens it will see these same filters."
        : "Couldn't copy automatically. Copy the address from your browser's address bar.";
      clearTimeout(setupShareViewButton.timer);
      setupShareViewButton.timer = setTimeout(() => { status.textContent = ""; }, 6000);
    }
  });
}

function renderCards(data) {
  const container = document.getElementById("database-cards");
  if (!container) return;

  const filteredData = getFilteredData(data);
  updateArticlesCount(filteredData.length, data.length);
  renderActiveFilters(); // chips and pill counts reflect the same filter state

  if (filteredData.length === 0) {
    container.innerHTML = '<p class="no-results">No articles match your filters. Try removing a filter or select Reset Filters.</p>';
    return;
  }

  container.innerHTML = "";
  const fragment = document.createDocumentFragment();
  filteredData.forEach((item) => {
    fragment.appendChild(createCardElement(item));
  });
  container.appendChild(fragment);
  fitCardPills(container);
}

/*
  Keeps every card's pill block to its reserved number of rows, so all cards are
  the same height: pills that would wrap past the last row are hidden and counted
  in "+N more". Re-run whenever cards render or the window is resized.
*/
function fitCardPills(root = document) {
  root.querySelectorAll(".card-outcomes").forEach((list) => {
    const pills = Array.from(list.querySelectorAll("li.tag"));
    const more = list.querySelector(".tag-more");
    const total = Number(list.dataset.total) || pills.length;
    const label = list.getAttribute("aria-label") || "";

    pills.forEach((pill) => { pill.hidden = false; });
    if (more) more.hidden = true;

    const fits = () => list.scrollHeight <= list.clientHeight + 1;
    const setMore = (count) => {
      if (!more) return;
      more.hidden = count <= 0;
      more.innerHTML = count > 0 ? `+${count} more<span class="visually-hidden"> ${escapeHTML(label)}</span>` : "";
    };

    let visible = pills.length;
    setMore(total - visible);
    // Drop pills from the end until everything (including "+N more") fits; always keep one
    while (!fits() && visible > 1) {
      visible -= 1;
      pills[visible].hidden = true;
      setMore(total - visible);
    }
  });
}

const debouncedFitCardPills = debounce(() => fitCardPills(), 120);
window.addEventListener("resize", debouncedFitCardPills);
if (document.fonts?.ready) {
  // Web fonts change text widths; refit once they have loaded
  document.fonts.ready.then(() => fitCardPills());
}

function updateArticlesCount(count, total) {
  const countElement = document.getElementById("articles-count");
  if (!countElement) return;

  const totalCount = Number.isFinite(total) ? total : count;
  const noun = totalCount === 1 ? "article" : "articles";
  countElement.textContent = count === totalCount
    ? `Showing all ${totalCount} ${noun}`
    : `Showing ${count} of ${totalCount} ${noun}`;
}

// Card structure (WCAG / ARIA):
//   <article aria-labelledby=title>
//     header: byline + badge + "Access Paper" link (a real <a>, never nested in a button)
//     <h3><button aria-haspopup="dialog"> title </button></h3>  opens the study panel
//     <ul> tags </ul>
// The full details live in the study panel (study-detail.js), not in the card, so the
// grid never reflows. Clicking anywhere on the card (except a link) also opens it.
function createCardElement(item) {
  const card = document.createElement("article");
  card.className = "database-card";
  const uid = item._uid;
  const titleId = `card-title-${uid}`;
  card.dataset.uid = String(uid);
  card.setAttribute("aria-labelledby", titleId);

  const safeTitle = escapeHTML(item.title || "Untitled Paper");
  const cardMetaHTML = createBylineHTML(item);
  const cardSettings = getCardSettings();
  const cardSummary = cardSettings ? createCardSummary(item, cardSettings) : "";
  const filterTags = cardSettings ? "" : createCombinedTagSection(item);
  const badgeHTML = createBadgeHTML(item);
  const doiLink = createAccessLinkHTML(item);
  const headerActions = badgeHTML || doiLink
    ? `<div class="card-header-actions">${badgeHTML}${doiLink}</div>`
    : "";

  card.innerHTML = `
    <div class="card-header">
      ${cardMetaHTML ? `<p class="card-meta">${cardMetaHTML}</p>` : "<span></span>"}
      ${headerActions}
    </div>
    <h3 class="card-title" id="${titleId}">
      <button type="button" class="card-toggle" aria-haspopup="dialog" title="${safeTitle}">${safeTitle}</button>
    </h3>
    ${cardSummary}
    ${filterTags ? `<div class="card-tags">${filterTags}</div>` : ""}
  `;

  const openButton = card.querySelector(".card-toggle");
  const openDetail = () => {
    if (window.StudyDetail) window.StudyDetail.open(uid, openButton);
  };

  openButton.addEventListener("click", (event) => {
    event.stopPropagation();
    openDetail();
  });

  card.addEventListener("click", (event) => {
    if (event.target.closest("a, button")) return;
    // Don't open when the user is selecting text to copy it
    const selection = window.getSelection ? window.getSelection().toString() : "";
    if (selection.length > 0) return;
    openDetail();
  });

  return card;
}

// "Yan et al. • 2021" on one line, journal in italics on the next
function createBylineHTML(item) {
  const primary = [item.authors_abbrev, item.year].filter(Boolean).map(escapeHTML).join(" • ");
  const parts = [];
  if (primary) parts.push(`<span class="card-meta-primary">${primary}</span>`);
  if (item.venue) parts.push(`<span class="card-meta-venue" title="${escapeHTML(item.venue)}">${escapeHTML(item.venue)}</span>`);
  return parts.join("");
}

// Badge for articles whose "badge" column is TRUE.
//   compact (cards): with "icon" + "iconOnly" in config, just the icon in a small circle;
//     the description is its alt text and hover tooltip.
//   full (study panel): icon plus the description written out, since touch screens
//     have no hover to reveal a tooltip.
function createBadgeHTML(item, { variant = "compact" } = {}) {
  if (!badgeSettings || item.badge !== true) return "";
  const label = escapeHTML(badgeSettings.label);
  const description = badgeSettings.description ? escapeHTML(badgeSettings.description) : "";
  const fullText = description || label;
  const iconSrc = badgeSettings.icon ? escapeHTML(badgeSettings.icon) : "";

  if (variant === "full") {
    const icon = iconSrc
      ? `<img class="card-badge__icon" src="${iconSrc}" alt="" width="20" height="20">`
      : `<i class="bi bi-patch-check-fill" aria-hidden="true"></i>`;
    return `<span class="card-badge card-badge--full">${icon}${fullText}</span>`;
  }

  if (iconSrc && badgeSettings.iconOnly) {
    return `<span class="card-badge card-badge--icon" title="${fullText}"><img class="card-badge__icon" src="${iconSrc}" alt="${label}: ${fullText}" width="20" height="20"></span>`;
  }

  const icon = iconSrc
    ? `<img class="card-badge__icon" src="${iconSrc}" alt="" width="16" height="16">`
    : `<i class="bi bi-patch-check-fill" aria-hidden="true"></i>`;
  return `<span class="card-badge"${description ? ` title="${description}"` : ""}>${icon}${label}${description ? `<span class="visually-hidden">: ${description}</span>` : ""}</span>`;
}

/*
  The doi_link column may hold a full URL (https://…), a bare DOI
  (10.1016/j.childyouth.2020.105000), or a DOI written as "doi:10…" or
  "doi.org/10…". DOIs are turned into https://doi.org/ links.
*/
function getAccessURL(item) {
  const value = item.doi_link ? item.doi_link.trim() : "";
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  const doi = value.replace(/^(?:doi:\s*|(?:dx\.)?doi\.org\/)/i, "");
  if (/^10\.\d{4,}\/\S+$/.test(doi)) {
    return `https://doi.org/${doi.split("/").map(encodeURIComponent).join("/")}`;
  }
  return "";
}

function createAccessLinkHTML(item) {
  const url = getAccessURL(item);
  if (!url) return "";
  const safeTitle = escapeHTML(item.title || "this article");
  return `<a class="doi-flag" href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Access<span class="visually-hidden"> paper for ${safeTitle} (opens in a new tab)</span><i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>`;
}

/*-------------------------------------------------------------------
  # CARD SUMMARY ("card" in config.json)
  Cards carry only what helps people find and sort studies: the filter
  fields. Everything else (participants, location, methods...) is in the
  study panel.
    "fields":  filter keys shown as labelled lines, e.g. Diagnosis: Cancer
    "tags":    one filter key shown as pills (e.g. outcomes)
    "maxTags": pills shown before "+N more"
  Values matching an active filter are highlighted, and matching pills are
  moved to the front so they are never hidden behind "+N more".
  Without a "card" section, cards fall back to the template's merged tags.
-------------------------------------------------------------------*/
function getCardSettings() {
  const card = appConfig?.card;
  if (!isObject(card)) return null;
  const known = new Set(FILTER_KEYS);
  const fields = Array.isArray(card.fields) ? card.fields.filter((key) => known.has(key)) : [];
  const tags = known.has(card.tags) ? card.tags : null;
  // optional hard cap on pills; by default as many as fit in "tagRows" rows are shown
  const maxTags = Number.isInteger(card.maxTags) && card.maxTags > 0 ? card.maxTags : Infinity;
  const tagRows = Number.isInteger(card.tagRows) && card.tagRows > 0 ? card.tagRows : 2;
  return fields.length || tags ? { fields, tags, maxTags, tagRows } : null;
}

function createCardSummary(item, { fields, tags, maxTags, tagRows }) {
  const isMatch = (key, value) => (activeFilters[key] || []).includes(value);
  const renderValue = (key, value) => {
    const text = escapeHTML(getDisplayTagValue(value) || value);
    return isMatch(key, value)
      ? `<mark class="card-match">${text}<span class="visually-hidden"> (matches your filter)</span></mark>`
      : `<span class="card-value">${text}</span>`;
  };

  const facts = fields
    .map((key) => {
      const values = getItemValues(item[key]);
      const label = escapeHTML(filterLabels[key] || key);
      // Always render the line (with "—" when empty) so every card has the same rows
      if (values.length === 0) {
        return `
        <div class="card-fact">
          <dt>${label}</dt>
          <dd class="card-fact--empty"><span aria-hidden="true">—</span><span class="visually-hidden">Not reported</span></dd>
        </div>`;
      }
      const fullText = escapeHTML(values.map((value) => getDisplayTagValue(value) || value).join(", "));
      return `
        <div class="card-fact">
          <dt>${label}</dt>
          <dd title="${fullText}">${values.map((value) => renderValue(key, value)).join('<span class="card-sep" aria-hidden="true"> · </span>')}</dd>
        </div>`;
    })
    .join("");

  let pills = "";
  if (tags) {
    const values = getItemValues(item[tags]);
    // matches first, then the rest in their original order
    const ordered = [...values.filter((v) => isMatch(tags, v)), ...values.filter((v) => !isMatch(tags, v))];
    const shown = ordered.slice(0, maxTags);
    const label = escapeHTML(filterLabels[tags] || tags);
    // All pills are rendered; fitCardPills() hides the ones that don't fit in
    // `tagRows` rows and updates "+N more". The block always reserves those rows.
    pills = `
      <ul class="tag-container card-outcomes" aria-label="${label}" data-tag-rows="${tagRows}" data-total="${ordered.length}" style="--tag-rows: ${tagRows}">
        ${shown.map((value) => `<li class="tag${isMatch(tags, value) ? " tag--match" : ""}">${renderValue(tags, value)}</li>`).join("")}
        <li class="tag-more" hidden></li>
      </ul>`;
  }

  if (!facts && !pills) return "";
  return `
    <div class="card-summary">
      ${facts ? `<dl class="card-facts">${facts}</dl>` : ""}
      ${pills}
    </div>`;
}

function createTagSection(label, values) {
  const tags = getItemValues(values);
  if (tags.length === 0) return "";
  const safeLabel = label ? escapeHTML(label) : "";
  const tagsHTML = tags
    .map((value) => `<li class="tag">${escapeHTML(value)}</li>`)
    .join("");
  const heading = safeLabel ? `${safeLabel}:` : "";
  return `
    <div class="tag-section">
      <div class="tag-heading">${heading}</div>
      <ul class="tag-container">${tagsHTML}</ul>
    </div>
  `;
}

function createCombinedTagSection(item) {
  const allValues = FILTER_KEYS
    .filter((key) => key !== BADGE_FILTER_KEY)
    .flatMap((key) => getItemValues(item[key]));
  const seen = new Set();
  const tags = [];

  allValues.forEach((value) => {
    const displayValue = getDisplayTagValue(value);
    if (!displayValue) return;
    const normalized = displayValue.toLowerCase();
    if (seen.has(normalized)) return;
    seen.add(normalized);
    tags.push(displayValue);
  });

  if (tags.length === 0) return "";

  const sortedTags = tags.sort((a, b) => a.localeCompare(b));

  return `<ul class="tag-container" aria-label="Tags">${sortedTags
    .map((tag) => `<li class="tag">${escapeHTML(tag)}</li>`)
    .join("")}</ul>`;
}

// One label/value pair inside the card's <dl>. Trailing colons in config labels
// (e.g. "Methods:") are dropped because the layout already separates label and value.
// fieldConfig is the field's entry in config.json "infoFields". Optional formats:
//   "counts": a "Type=n, Type=n" value becomes a small table (see createCountsTable)
//   "list":   a semicolon-separated value becomes a bulleted inline list (see createValueList)
// record is the whole article; a counts table uses it to add a column from another
// field (see getMergedColumn).
function createDetailTextSection(label, value, fieldConfig = {}, record = null) {
  if (!value || value.trim() === "" || value.trim() === "-") return "";
  const cleanLabel = typeof label === "string" ? label.trim().replace(/:+$/, "") : "";
  const safeLabel = escapeHTML(cleanLabel);

  let content = "";
  if (fieldConfig?.format === "counts") {
    content = createCountsTable(value, cleanLabel, fieldConfig, getMergedColumn(fieldConfig, record, value));
  } else if (fieldConfig?.format === "list") {
    content = createValueList(value);
  }
  content = content || escapeHTML(value.trim());

  return `
    <div class="detail-item">
      <dt class="detail-heading">${safeLabel}</dt>
      <dd class="detail-value">${content}</dd>
    </div>
  `;
}

// "first day of camp; last day of camp" -> a list whose items CSS shows inline with
// bullet markers and an initial capital, so no semicolons are visible.
function createValueList(value) {
  const items = getItemValues(value);
  if (items.length === 0) return "";
  return `<ul class="value-list">${items
    .map((item) => `<li>${escapeHTML(item)}</li>`)
    .join("")}</ul>`;
}

// Parses "Campers=16, Parent Campers=11" into [{ name, count }]. Returns null if any
// entry lacks an "=", so a malformed cell is shown as plain text instead of being lost.
function parseCountsValue(value) {
  const entries = String(value)
    // split only on commas/semicolons that start a new "Name=" entry, so "1,200" stays whole
    .split(/[,;](?=[^,;=]+=)/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const separator = part.lastIndexOf("=");
      if (separator <= 0) return null;
      return {
        name: part.slice(0, separator).trim(),
        count: part.slice(separator + 1).trim()
      };
    });

  if (entries.length === 0 || entries.some((entry) => !entry || !entry.name)) return null;
  return entries;
}

/*
  A counts field in config.json can pull another "Type=value" field into its table
  as an extra column, e.g. Research Participants with "mergeField": "info4" and
  "mergeHeading": "Ages" shows each group's ages beside its count. Values are
  matched to rows by group name. Returns null (no merge) unless every entry of the
  other field matches a row, so nothing is ever dropped.
*/
function getMergedColumn(fieldConfig, record, value) {
  const mergeKey = fieldConfig?.mergeField;
  if (!mergeKey || !record) return null;
  const rows = parseCountsValue(value);
  const extra = parseCountsValue(record[mergeKey] || "");
  if (!rows || !extra) return null;
  const names = new Set(rows.map(({ name }) => name.toLowerCase()));
  if (!extra.every(({ name }) => names.has(name.toLowerCase()))) return null;
  const valuesByName = new Map(extra.map(({ name, count }) => [name.toLowerCase(), count]));
  return { heading: fieldConfig.mergeHeading || "", valuesByName };
}

// True when field `key` of this article is already shown as a column of another
// field's table, so the study panel doesn't show it a second time.
function isInfoFieldMerged(key, record) {
  return INFO_KEYS.some((otherKey) => {
    const config = appConfig?.infoFields?.[otherKey];
    return otherKey !== key
      && config?.format === "counts"
      && config.mergeField === key
      && getMergedColumn(config, record, record?.[otherKey] || "") !== null;
  });
}

// Two-column table: type | n (plus an optional third column, see getMergedColumn). Counts that aren't numbers (e.g. "N/A") show as
// "not reported". A total row is added when there are 2+ rows and every count is a number.
function createCountsTable(value, label, fieldConfig = {}, mergedColumn = null) {
  const entries = parseCountsValue(value);
  if (!entries) return "";

  const nameHeading = escapeHTML(fieldConfig.nameHeading || "Type");
  // Optional "countHeadingSpoken" gives screen readers a clearer name for a symbol
  // heading such as "#" (otherwise read aloud as "number sign" or "pound").
  const countHeadingText = escapeHTML(fieldConfig.countHeading || "n");
  const countHeading = fieldConfig.countHeadingSpoken
    ? `<span aria-hidden="true">${countHeadingText}</span><span class="visually-hidden">${escapeHTML(fieldConfig.countHeadingSpoken)}</span>`
    : countHeadingText;
  const isNumber = (count) => /^\d+(\.\d+)?$/.test(count.replace(/,/g, ""));

  const notReported = `<span class="counts-missing">not reported</span>`;
  const mergedCell = (name) => {
    if (!mergedColumn) return "";
    const raw = (mergedColumn.valuesByName.get(name.toLowerCase()) || "").trim();
    const shown = raw && !/^(n\/?a|-)$/i.test(raw) ? escapeHTML(raw) : notReported;
    return `<td class="counts-table__extra">${shown}</td>`;
  };

  const rows = entries
    .map(({ name, count }) => {
      const countCell = isNumber(count) ? escapeHTML(count) : notReported;
      return `<tr><th scope="row">${escapeHTML(name)}</th><td>${countCell}</td>${mergedCell(name)}</tr>`;
    })
    .join("");
  const extraHeading = mergedColumn
    ? `<th scope="col" class="counts-table__extra">${escapeHTML(mergedColumn.heading)}</th>`
    : "";

  const allNumeric = entries.every(({ count }) => isNumber(count));
  const total = allNumeric && entries.length > 1
    ? entries.reduce((sum, { count }) => sum + Number(count.replace(/,/g, "")), 0)
    : null;
  const footer = total !== null
    ? `<tfoot><tr><th scope="row">Total</th><td>${total.toLocaleString("en-US")}</td>${mergedColumn ? "<td></td>" : ""}</tr></tfoot>`
    : "";

  return `
    <table class="counts-table">
      <caption class="visually-hidden">${escapeHTML(label)}</caption>
      <thead><tr><th scope="col">${nameHeading}</th><th scope="col">${countHeading}</th>${extraHeading}</tr></thead>
      <tbody>${rows}</tbody>
      ${footer}
    </table>
  `;
}

function getFilteredData(data) {
  return data.filter((item) => {
    const isVenueFilterEnabled = filterVisibility[VENUE_FILTER_KEY] !== false;
    if (isVenueFilterEnabled && venueOptions.length > 0) {
      if (activeVenues.size === 0) {
        return false;
      }

      const venueName = normalizeVenue(item.venue);
      if (!activeVenues.has(venueName)) {
        return false;
      }
    }

    return FILTER_KEYS.every((key) => {
      const active = activeFilters[key];
      if (!filterVisibility[key]) {
        return true;
      }
      if (!active || active.length === 0) return true;
      const values = getItemValues(item[key]);
      return active.some((selected) => values.includes(selected));
    });
  });
}

/*
  Articles are listed newest first; articles from the same year are ordered
  alphabetically by author.
*/
function compareRecords(a, b) {
  const yearA = parseInt(a.year, 10);
  const yearB = parseInt(b.year, 10);
  const hasA = Number.isFinite(yearA);
  const hasB = Number.isFinite(yearB);
  if (hasA !== hasB) return hasA ? -1 : 1; // undated articles go last
  if (hasA && yearA !== yearB) return yearB - yearA;
  return (a.authors_abbrev || "").localeCompare(b.authors_abbrev || "", undefined, { sensitivity: "base" });
}

/*
  Order of the options inside a filter. A filter in config.json can list its
  values in an "order" array (e.g. session-length ranges) to set that order by
  hand; values not in the list follow, sorted alphabetically.
*/
function getFilterValueComparator(key) {
  const configuredOrder = appConfig?.filters?.[key]?.order;
  const rank = new Map();
  if (Array.isArray(configuredOrder)) {
    configuredOrder.forEach((value, index) => {
      const normalized = getDisplayTagValue(String(value)).toLowerCase();
      if (!rank.has(normalized)) rank.set(normalized, index);
    });
  }
  return (a, b) => {
    const displayA = getDisplayTagValue(a);
    const displayB = getDisplayTagValue(b);
    const rankA = rank.get(displayA.toLowerCase());
    const rankB = rank.get(displayB.toLowerCase());
    if (rankA !== undefined || rankB !== undefined) {
      if (rankA === undefined) return 1;
      if (rankB === undefined) return -1;
      if (rankA !== rankB) return rankA - rankB;
    }
    return displayA.localeCompare(displayB);
  };
}

function getItemValues(rawValue) {
  if (!rawValue) return [];
  return rawValue
    .split(";")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function updateFilterCounts() {
  const filteredData = getFilteredData(database);

  FILTER_KEYS.forEach((key) => {
    const groupVisible = filterVisibility[key];
    const counts = {};
    filteredData.forEach((item) => {
      getItemValues(item[key]).forEach((value) => {
        counts[value] = (counts[value] || 0) + 1;
      });
    });

    document
      .querySelectorAll(`#${key}-filters label`)
      .forEach((label) => {
        const checkbox = label.querySelector("input[type='checkbox']");
        const countSpan = label.querySelector(".filter-count");
        if (!checkbox || !countSpan) return;

        const filterValue = checkbox.value.trim();
        const count = counts[filterValue] || 0;
        countSpan.textContent = `[${count}]`;

        if (count === 0 || !groupVisible) {
          label.classList.add("disabled-filter");
        } else {
          label.classList.remove("disabled-filter");
        }

        checkbox.disabled = !groupVisible;
      });
  });

  const venueGroupVisible = filterVisibility[VENUE_FILTER_KEY] !== false;
  const venueCounts = {};
  filteredData.forEach((item) => {
    const normalizedVenue = normalizeVenue(item.venue);
    if (normalizedVenue) {
      venueCounts[normalizedVenue] = (venueCounts[normalizedVenue] || 0) + 1;
    }
  });

  const venueContainer = document.getElementById("venue-filter-options");
  if (venueContainer) {
    venueContainer.querySelectorAll("label").forEach((label) => {
      const checkbox = label.querySelector("input[type='checkbox']");
      const countSpan = label.querySelector(".filter-count");
      if (!checkbox || !countSpan) return;

      const normalizedVenue = checkbox.value.trim();
      const count = venueCounts[normalizedVenue] || 0;
      countSpan.textContent = `[${count}]`;

      if (count === 0 || !venueGroupVisible) {
        label.classList.add("disabled-filter");
      } else {
        label.classList.remove("disabled-filter");
      }

      checkbox.disabled = !venueGroupVisible;
      if (!venueGroupVisible) {
        checkbox.setAttribute("aria-disabled", "true");
      } else {
        checkbox.removeAttribute("aria-disabled");
      }
    });
  }

}

function handleFilterGroupToggle(key, isEnabled) {
  setFilterGroupState(key, isEnabled);

  renderCards(database);
  updateFilterCounts();
}

function setFilterGroupState(key, isEnabled) {
  const isVenueFilter = key === VENUE_FILTER_KEY;
  filterVisibility[key] = isEnabled;
  const group = document.querySelector(`.filter-group[data-filter-group='${key}']`);
  const toggleRow = document.querySelector(`.filter-toggle-row[data-filter-toggle-row='${key}']`);
  const toggleInput = document.querySelector(`.filter-toggle input[data-filter-toggle='${key}']`);

  if (toggleInput && toggleInput.checked !== isEnabled) {
    toggleInput.checked = isEnabled;
  }

  if (toggleRow) {
    // Visual "off" styling only: the switch itself stays operable, so no aria-disabled
    toggleRow.classList.toggle("filter-toggle-row--disabled", !isEnabled);
  }

  if (!group) return;

  group.classList.toggle("filter-group--collapsed", !isEnabled);
  if (isEnabled) {
    group.removeAttribute("hidden");
  } else {
    group.setAttribute("hidden", "true");
  }

  const optionsContainer = group.querySelector(".filter-options");
  if (optionsContainer) {
    optionsContainer.hidden = !isEnabled;
    optionsContainer.setAttribute("aria-hidden", String(!isEnabled));
  }

  if (!isVenueFilter) {
    group
      .querySelectorAll(".filter-options input[type='checkbox']")
      .forEach((checkbox) => {
        checkbox.disabled = !isEnabled;
        if (!isEnabled) {
          checkbox.checked = false;
        }
      });

    if (!isEnabled && Object.prototype.hasOwnProperty.call(activeFilters, key)) {
      activeFilters[key] = [];
    }
      return;
  }

  setVenueFilterEnabledState(isEnabled);
  if (!isEnabled) {
    resetVenueFilters();
  }
}

function initializeVenueFilters(data) {
  const venueContainer = document.getElementById("venue-filter-options");
  const venueCard = document.querySelector(`.filter-group[data-filter-group='${VENUE_FILTER_KEY}']`);
  const toggleRow = document.querySelector(`.filter-toggle-row[data-filter-toggle-row='${VENUE_FILTER_KEY}']`);
  if (!venueContainer || !Array.isArray(data)) return;

  const venueMap = new Map();
  const venueCounts = new Map();
  data.forEach((item) => {
    const label = (item?.venue || "").trim();
    if (label.length === 0) return;
    const normalized = normalizeVenue(label);
    if (!venueMap.has(normalized)) {
      venueMap.set(normalized, label);
    }
    venueCounts.set(normalized, (venueCounts.get(normalized) || 0) + 1);
  });

  venueOptions = Array.from(venueMap.entries())
    .map(([normalized, label]) => ({ normalized, label }))
    .sort((a, b) => a.label.localeCompare(b.label));

  if (venueOptions.length === 0) {
    venueContainer.innerHTML = "";
    activeVenues = new Set();
    venueCard?.classList.add("filter-group--empty");
    venueCard?.setAttribute("hidden", "true");
    toggleRow?.setAttribute("hidden", "true");
    return;
  }

  toggleRow?.removeAttribute("hidden");
  venueCard?.classList.remove("filter-group--empty");
  venueCard?.removeAttribute("hidden");
  venueContainer.innerHTML = "";
  activeVenues = new Set(venueOptions.map((option) => option.normalized));

  venueOptions.forEach((option) => {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = option.normalized;
    const checkboxId = `venue-${option.normalized.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
    checkbox.id = checkboxId;
    checkbox.checked = true;
    checkbox.dataset.venue = option.normalized;
    checkbox.addEventListener("change", (event) => {
      handleVenueCheckboxChange(option.normalized, event.target.checked);
    });

    const label = document.createElement("label");
    label.className = "venue-filter-option";
    label.htmlFor = checkboxId;
    label.appendChild(checkbox);

    const textSpan = document.createElement("span");
    textSpan.className = "filter-option-text";
    textSpan.textContent = option.label;
    label.appendChild(textSpan);

    const countSpan = document.createElement("span");
    countSpan.className = "filter-count";
    countSpan.textContent = `[${venueCounts.get(option.normalized) || 0}]`;
    label.appendChild(countSpan);

    venueContainer.appendChild(label);
  });

  const isEnabled = filterVisibility[VENUE_FILTER_KEY] !== false;
  setFilterGroupState(VENUE_FILTER_KEY, isEnabled);
}

function resetVenueFilters() {
  activeVenues = new Set(venueOptions.map((option) => option.normalized));
  document
    .querySelectorAll("#venue-filter-options input[type='checkbox']")
    .forEach((checkbox) => {
      checkbox.checked = true;
    });
}

function setVenueFilterEnabledState(isEnabled) {
  document
    .querySelectorAll("#venue-filter-options input[type='checkbox']")
    .forEach((checkbox) => {
      checkbox.disabled = !isEnabled;
      if (isEnabled) {
        checkbox.removeAttribute("aria-disabled");
      } else {
        checkbox.setAttribute("aria-disabled", "true");
      }
    });
}

function handleVenueCheckboxChange(normalizedName, isChecked) {
  if (!normalizedName || filterVisibility[VENUE_FILTER_KEY] === false) {
    return;
  }

  if (isChecked) {
    activeVenues.add(normalizedName);
  } else {
    activeVenues.delete(normalizedName);
  }

  renderCards(database);
  debouncedUpdateFilterCounts();
}

function normalizeVenue(value) {
  return (value || "").trim().toLowerCase();
}

function setupResetButton() {
  const resetButton = document.getElementById("reset-filters");
  if (!resetButton) return;

  resetButton.addEventListener("click", () => {
    document
      .querySelectorAll(".filter-options input[type='checkbox']")
      .forEach((checkbox) => {
        checkbox.checked = false;
      });

    activeFilters = createEmptyFilterState();
    filterVisibility = createDefaultFilterVisibility();

    document
      .querySelectorAll(".filter-toggle input[type='checkbox']")
      .forEach((toggle) => {
        const key = toggle.dataset.filterToggle;
        toggle.checked = true;
        setFilterGroupState(key, true);
      });

    resetVenueFilters();
    syncURLWithFilters();
    renderCards(database);
    updateFilterCounts();
  });
}

function setupFilterToggle() {
  const toggleButton = document.getElementById("toggle-filters");
  const filtersSection = document.querySelector(".filters");
  if (!toggleButton || !filtersSection) return;

  if (!filtersSection.id) filtersSection.id = "filters-panel";
  toggleButton.setAttribute("aria-controls", filtersSection.id);

  const setCollapsed = (isCollapsed) => {
    filtersSection.hidden = isCollapsed;
    filtersSection.classList.toggle("collapsed", isCollapsed);
    toggleButton.setAttribute("aria-expanded", String(!isCollapsed));
    toggleButton.innerHTML = isCollapsed
      ? '<i class="bi bi-arrow-down" aria-hidden="true"></i> Show Filters'
      : '<i class="bi bi-arrow-up" aria-hidden="true"></i> Hide Filters';
  };

  // Start collapsed on small screens so the articles are visible without scrolling
  setCollapsed(window.matchMedia(MOBILE_FILTERS_QUERY).matches);

  toggleButton.addEventListener("click", () => {
    setCollapsed(!filtersSection.hidden);
  });
}

// Floating "Filters" button: appears once the filter panel has scrolled out of view
// and brings the user back to it (opening it first if it was collapsed).
function setupBackToFilters() {
  const button = document.getElementById("back-to-filters");
  const filtersSection = document.querySelector(".filters-section");
  const toggleButton = document.getElementById("toggle-filters");
  const filtersPanel = document.querySelector(".filters");
  if (!button || !filtersSection || typeof IntersectionObserver === "undefined") return;

  new IntersectionObserver(([entry]) => {
    const scrolledPast = !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
    button.hidden = !scrolledPast;
  }).observe(filtersSection);

  button.addEventListener("click", () => {
    if (filtersPanel?.hidden) {
      toggleButton?.click();
    }
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    filtersSection.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
    const focusTarget = toggleButton || filtersSection.querySelector(".filter-pill, input, button");
    focusTarget?.focus({ preventScroll: true });
  });
}

async function loadConfig() {
  let mergedConfig = cloneObject(defaultConfig);
  configuredFilters = {};
  hasExplicitFilterConfig = false;
  configuredInfoFields = {};
  hasExplicitInfoConfig = false;
  try {
    const response = await fetch("assets/config.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Config not found");
    const userConfig = await response.json();
    hasExplicitFilterConfig = Object.prototype.hasOwnProperty.call(userConfig, "filters");
    configuredFilters = hasExplicitFilterConfig && isObject(userConfig.filters)
      ? cloneObject(userConfig.filters)
      : {};
    hasExplicitInfoConfig = isObject(userConfig.infoFields);
    configuredInfoFields = hasExplicitInfoConfig ? cloneObject(userConfig.infoFields) : {};
    mergedConfig = mergeDeep(defaultConfig, userConfig);
  } catch (error) {
    console.warn("Using default configuration due to error loading config:", error);
  }
  appConfig = mergedConfig;
}

function buildFilterLabels(config, keys) {
  const labels = {};
  const keysToUse = Array.isArray(keys) && keys.length > 0 ? keys : FILTER_KEYS;
  keysToUse.forEach((key, index) => {
    const fallback = defaultConfig.filters[key]?.label || getDefaultFilterLabel(key, index);
    const override = config?.filters?.[key]?.label;
    labels[key] = typeof override === "string" && override.trim().length > 0 ? override.trim() : fallback;
  });
  return labels;
}

function buildInfoLabels(config) {
  const labels = {};
  INFO_KEYS.forEach((key, index) => {
    const fallback = defaultConfig.infoFields[key]?.label || `Info ${index + 1}`;
    const override = config?.infoFields?.[key]?.label;
    labels[key] = typeof override === "string" && override.trim().length > 0 ? override.trim() : fallback;
  });
  return labels;
}

function applyColorTheme(colorOverrides) {
  const root = document.documentElement;
  if (!root) {
    return;
  }

  const defaults = isObject(defaultConfig.colors) ? defaultConfig.colors : {};
  const overrides = isObject(colorOverrides) ? colorOverrides : {};

  Object.entries(COLOR_VARIABLE_MAP).forEach(([configKey, cssVar]) => {
    const overrideValue = overrides[configKey];
    const fallbackValue = defaults[configKey];
    const resolvedValue = typeof overrideValue === "string" && overrideValue.trim().length > 0
      ? overrideValue.trim()
      : fallbackValue;

    if (typeof resolvedValue === "string" && resolvedValue.trim().length > 0) {
      root.style.setProperty(cssVar, resolvedValue.trim());
    }
  });
}

function applyConfig(config, filterLabelsMap) {
  applyColorTheme(config?.colors);

  const siteTitle = config?.site?.pageTitle || defaultConfig.site.pageTitle;
  document.title = siteTitle;

  const heroTitleElement = document.querySelector(".hero-text .hero-title");
  if (heroTitleElement) {
    const heroTitle = typeof siteTitle === "string" && siteTitle.trim().length > 0
      ? siteTitle.trim()
      : config?.site?.heroHeading || defaultConfig.site.heroHeading;
    heroTitleElement.textContent = heroTitle;
  }

  const heroSubtitleElement = document.querySelector(".hero-text .hero-subtitle");
  if (heroSubtitleElement) {
    const subtitleValue = typeof config?.site?.pageSubtitle === "string" ? config.site.pageSubtitle : "";
    const trimmedSubtitle = subtitleValue.trim();
    const defaultSubtitle = typeof defaultConfig.site.pageSubtitle === "string" ? defaultConfig.site.pageSubtitle : "";
    const shouldUseDefault = trimmedSubtitle.length === 0 && subtitleValue === defaultSubtitle;
    const subtitleToUse = shouldUseDefault ? defaultSubtitle : trimmedSubtitle;

    heroSubtitleElement.textContent = subtitleToUse;
    heroSubtitleElement.style.display = subtitleToUse ? "" : "none";
  }

  const addButton = document.querySelector(".add-article-btn");
  if (addButton) {
    const buttonTextNode = addButton.querySelector(".add-article-text") || addButton;
    const buttonText = config?.site?.submitButtonText || defaultConfig.site.submitButtonText;
    buttonTextNode.textContent = buttonText;

    const submitLink = config?.site?.submitButtonLink;
    addButton.onclick = null;
    addButton.style.display = "";
    addButton.removeAttribute("aria-disabled");

    if (submitLink) {
      addButton.onclick = (event) => {
        event.preventDefault();
        window.open(submitLink, "_blank");
      };
    } else {
      addButton.style.display = "none";
      addButton.setAttribute("aria-disabled", "true");
    }
  }

  FILTER_KEYS.forEach((key) => {
    document.querySelectorAll(`[data-config-filter="${key}"]`).forEach((heading) => {
      heading.textContent = filterLabelsMap[key] || heading.textContent;
    });
  });

  const faviconLink = document.querySelector("link[rel='icon']");
  const faviconPath = config?.branding?.favicon || defaultConfig.branding.favicon;
  if (faviconLink && faviconPath) {
    faviconLink.setAttribute("href", faviconPath);
  }
}

function mergeDeep(target, source) {
  if (Array.isArray(source)) {
    return source.slice();
  }

  if (!isObject(source)) {
    return source;
  }

  const base = isObject(target) ? target : {};
  const output = {};

  Object.keys(base).forEach((key) => {
    output[key] = cloneObject(base[key]);
  });

  Object.keys(source).forEach((key) => {
    output[key] = mergeDeep(base[key], source[key]);
  });

  return output;
}

function isObject(item) {
  return Boolean(item) && typeof item === "object" && !Array.isArray(item);
}

function cloneObject(obj) {
  if (obj === undefined) {
    return undefined;
  }
  return JSON.parse(JSON.stringify(obj));
}

function debounce(fn, delay) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function truncateText(text, maxLength) {
  if (!text || text.length <= maxLength) return text || "";
  return `${text.slice(0, maxLength - 1).trim()}…`;
}

function escapeHTML(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>'\"]/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return char;
    }
  });
}

function decodeEntities(encodedString) {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = encodedString;
  return textarea.value;
}

/*-------------------------------------------------------------------
  # LitDB: read-only interface for other views
  The study panel (study-detail.js) uses this, and future views such as
  report export or charts should too, rather than reaching into this file's
  internals. Available once the "litdb:ready" event has fired on document.
-------------------------------------------------------------------*/
window.LitDB = {
  // data
  getRecords: () => database.slice(),
  getFilteredRecords: () => getFilteredData(database),
  getRecordByUid: (uid) => database.find((record) => record._uid === uid) || null,
  getRecordByStudyId: (studyId) => database.find((record) => record.studyId === String(studyId)) || null,
  getActiveFilters: () => cloneObject(activeFilters),
  // field definitions
  getFilterKeys: () => FILTER_KEYS.filter((key) => key !== BADGE_FILTER_KEY),
  getFilterLabel: (key) => filterLabels[key] || key,
  getInfoKeys: () => INFO_KEYS.slice(),
  getInfoLabel: (key) => infoLabels[key] || key,
  getInfoFieldConfig: (key) => appConfig?.infoFields?.[key] || {},
  isInfoFieldMerged,
  // shared helpers so every view formats values the same way
  getItemValues,
  getDisplayTagValue,
  escapeHTML,
  createBylineHTML,
  createBadgeHTML,
  createAccessLinkHTML,
  createDetailTextSection
};
