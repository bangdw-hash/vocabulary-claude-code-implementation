const APP = "https://bangdw-hash.github.io/vocabulary-claude-code-implementation/";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "save", title: "문맥 단어장에 저장: '%s'", contexts: ["selection"] });
});

// 페이지 안에서 실행된다: 선택 부분이 들어 있는 문장을 찾는다.
function pick() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  let block = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  while (block.parentElement && getComputedStyle(block).display.startsWith("inline")) block = block.parentElement;
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const end = start + range.toString().length;
  const text = block.textContent;
  let from = 0, to = text.length;
  for (const m of text.matchAll(/[.!?]["'”’)]*\s+/g)) {
    const cut = m.index + m[0].length;
    if (cut <= start) from = cut;
    else if (m.index + 1 >= end) { to = cut; break; }
  }
  return { expression: range.toString().trim(), sentence: text.slice(from, to).replace(/\s+/g, " ").trim() };
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  let found = null;
  try {
    [{ result: found }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pick });
  } catch { /* PDF 뷰어 등 스크립트를 넣을 수 없는 화면은 선택한 글만 보낸다 */ }
  const expression = found?.expression || info.selectionText.trim();
  const q = new URLSearchParams({ expression, text: found?.sentence ?? "", title: tab.title ?? "", url: tab.url ?? "" });
  chrome.tabs.create({ url: APP + "?" + q });
});
