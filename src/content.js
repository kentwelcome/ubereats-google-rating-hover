const PROCESSED_ATTR = "data-google-rating-hover-bound";
const CARD_SELECTORS = [
  "[data-testid='store-card']",
  "a[href*='/store/']",
  "[data-testid='store-row']"
];

const tooltip = createTooltip();
const observer = new MutationObserver(() => bindStoreCards());
let activeCard = null;
let hideTimer = null;

tooltip.addEventListener("mouseenter", cancelHideTooltip);
tooltip.addEventListener("mouseleave", onTooltipLeave);

bindStoreCards();
observer.observe(document.documentElement, { childList: true, subtree: true });

function bindStoreCards() {
  for (const selector of CARD_SELECTORS) {
    const cards = document.querySelectorAll(selector);
    for (const card of cards) {
      bindCard(card);
    }
  }
}

function bindCard(card) {
  if (!(card instanceof HTMLElement)) {
    return;
  }

  const rootCard = findCardRoot(card);
  if (!rootCard || rootCard.getAttribute(PROCESSED_ATTR) === "1") {
    return;
  }

  const storeMeta = extractStoreMeta(rootCard);
  if (!storeMeta.storeName) {
    return;
  }

  rootCard.setAttribute(PROCESSED_ATTR, "1");
  rootCard.addEventListener("mouseenter", () => onHoverEnter(rootCard, storeMeta));
  rootCard.addEventListener("mouseleave", (event) => onHoverLeave(event, rootCard));
}

function findCardRoot(node) {
  const closest = node.closest("[data-testid='store-card']") || node.closest("a[href*='/store/']");
  return closest instanceof HTMLElement ? closest : node;
}

function extractStoreMeta(card) {
  const headings = card.querySelectorAll("h1, h2, h3, h4, [role='heading']");
  let storeName = "";

  for (const heading of headings) {
    const text = cleanText(heading.textContent || "");
    if (isLikelyStoreName(text)) {
      storeName = text;
      break;
    }
  }

  if (!storeName) {
    const strongCandidate = cleanText(card.getAttribute("aria-label") || "");
    if (isLikelyStoreName(strongCandidate)) {
      storeName = strongCandidate;
    }
  }

  const allText = cleanText(card.innerText || "");
  const areaHint = deriveAreaHint(allText, storeName);

  return { storeName, areaHint };
}

function deriveAreaHint(text, storeName) {
  const lines = text
    .split("\n")
    .map((line) => cleanText(line))
    .filter(Boolean)
    .filter((line) => line !== storeName)
    .filter((line) => !/min|delivery|pickup|fee|\$|\b(\d+\.?\d*)\b/i.test(line));

  return lines.slice(0, 2).join(" ");
}

function isLikelyStoreName(text) {
  if (!text || text.length < 2 || text.length > 90) {
    return false;
  }

  return !/delivery|pickup|fee|minutes|sponsored/i.test(text);
}

function cleanText(text) {
  return (text || "").replace(/\s+/g, " ").trim();
}

async function onHoverEnter(card, storeMeta) {
  if (!storeMeta.storeName) {
    return;
  }

  activeCard = card;
  cancelHideTooltip();
  setTooltipState("loading");
  positionTooltip(card);
  showTooltip();

  let response;
  try {
    response = await chrome.runtime.sendMessage({
      type: "GET_PLACE_RATING",
      payload: {
        storeName: storeMeta.storeName,
        areaHint: storeMeta.areaHint
      }
    });
  } catch (_error) {
    setTooltipState("error", "Google rating unavailable");
    return;
  }

  if (!response?.ok) {
    setTooltipState("error", errorText(response?.error));
    return;
  }

  setTooltipState("success", formatRating(response.data), response.data.mapsUrl);
  positionTooltip(card);
}

function onHoverLeave(event, card) {
  const nextTarget = event.relatedTarget;
  if (nextTarget instanceof Node && (tooltip.contains(nextTarget) || card.contains(nextTarget))) {
    return;
  }

  scheduleHideTooltip();
}

function onTooltipLeave(event) {
  const nextTarget = event.relatedTarget;
  if (nextTarget instanceof Node && activeCard && activeCard.contains(nextTarget)) {
    return;
  }

  scheduleHideTooltip();
}

function formatRating(data) {
  const rating = typeof data?.rating === "number" ? data.rating.toFixed(1) : "N/A";
  const count = Number.isFinite(data?.userRatingCount)
    ? Number(data.userRatingCount).toLocaleString()
    : "0";

  return `Google: ★${rating} (${count} reviews)`;
}

function errorText(code) {
  switch (code) {
    case "NO_KEY":
      return "Set API key in extension options";
    case "NO_MATCH":
      return "Google rating unavailable";
    case "RATE_LIMITED":
      return "Rate limited, try again later";
    default:
      return "Google rating unavailable";
  }
}

function createTooltip() {
  const el = document.createElement("div");
  el.id = "ue-google-rating-tooltip";
  el.innerHTML = `
    <div class="ue-tooltip-text"></div>
    <a class="ue-tooltip-link" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
  `;
  document.body.appendChild(el);
  return el;
}

function setTooltipState(state, text = "", mapsUrl = "") {
  const textEl = tooltip.querySelector(".ue-tooltip-text");
  const linkEl = tooltip.querySelector(".ue-tooltip-link");
  if (!textEl || !linkEl) {
    return;
  }

  if (state === "loading") {
    textEl.textContent = "Fetching Google rating...";
    linkEl.style.display = "none";
    return;
  }

  textEl.textContent = text;
  if (state === "success" && mapsUrl) {
    linkEl.href = mapsUrl;
    linkEl.style.display = "inline-block";
  } else {
    linkEl.removeAttribute("href");
    linkEl.style.display = "none";
  }
}

function showTooltip() {
  tooltip.classList.add("visible");
}

function hideTooltip() {
  activeCard = null;
  tooltip.classList.remove("visible");
}

function scheduleHideTooltip() {
  cancelHideTooltip();
  hideTimer = setTimeout(() => {
    hideTooltip();
  }, 120);
}

function cancelHideTooltip() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function positionTooltip(card) {
  const rect = card.getBoundingClientRect();
  const top = window.scrollY + rect.top - 10;
  const left = window.scrollX + rect.left + rect.width / 2;

  tooltip.style.top = `${top}px`;
  tooltip.style.left = `${left}px`;
}
