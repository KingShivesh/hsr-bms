export function isPageAssetError(error) {
  const message = typeof error === "string" ? error : error?.message || "";
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading (?:css )?chunk .+ failed|unable to preload css|failed to load module script/i.test(message);
}

export function reloadCurrentPage(location = window.location) {
  // Reload code only. Never clear login storage, saved orders or financial intents.
  location.reload();
}
