const button = document.querySelector("#apply");
const status = document.querySelector("#status");

button.addEventListener("click", async () => {
  button.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || new URL(tab.url).origin !== "https://github.com") {
      status.textContent = "This extension works on github.com.";
      return;
    }
    const target = { tabId: tab.id };
    await chrome.scripting.insertCSS({ target, files: ["colors.css"] });
    await chrome.scripting.executeScript({ target, files: ["highlight.js"] });
    const [probe] = await chrome.scripting.executeScript({
      target,
      func: () => JSON.parse(document.documentElement.dataset.foundationGithubStatus || "null"),
    });
    const result = probe?.result;
    if (!result) {
      status.textContent = "The script started but did not report a result.";
    } else if (result.tokens) {
      status.textContent = `Highlighted ${result.blocks} lines or blocks.`;
    } else {
      status.textContent = result.isFoundationFile
        ? `Foundation file detected, but GitHub exposed ${result.rows} code cells.`
        : "No Foundation code found on this page.";
    }
  } catch (error) {
    status.textContent = error.message || "Chrome blocked access to this tab.";
  } finally {
    button.disabled = false;
  }
});
