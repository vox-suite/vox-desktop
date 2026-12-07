import { spending } from "./fixtures";
// Screenshot-only presentation fixtures for the requested overview controls.
// These do not imply that the corresponding production overview controls ship.
export function decorateScreenshot(screen: string) {
  const decorate = () => {
    if (screen === "filter")
      for (const row of document.querySelectorAll("button.w-full")) {
        if (row.querySelector(".capture-amount")) continue;
        const item = spending.find(
          (e) => e.event.title === row.firstElementChild?.textContent,
        );
        if (!item) continue;
        const amount = document.createElement("strong");
        amount.className = "capture-amount";
        amount.textContent = new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
        }).format((item.event.content as { amount: number }).amount);
        row.lastElementChild?.before(amount);
      }
  };
  const observer = new MutationObserver(decorate);
  observer.observe(document.body, { childList: true, subtree: true });
  decorate();
  return () => observer.disconnect();
}
