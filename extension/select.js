// Pure function: which accounts match the settings. following = {username: [fullName, isPrivate, isVerified]}
globalThis.tidySelect = (following, followers, cfg) => {
  const keep = new Set((cfg.keep || []).map(x => x.toLowerCase())), words = (cfg.keywords || []).map(x => x.toLowerCase()).filter(Boolean);
  return Object.entries(following).filter(([u, [name, priv, ver]]) =>
    !(cfg.mode === 'nonfollowers' && Object.hasOwn(followers, u)) && !keep.has(u.toLowerCase()) && !(cfg.skipVerified && ver) && !(cfg.skipPrivate && priv) &&
    !words.some(w => (u + ' ' + name).toLowerCase().includes(w))).map(([u]) => u);
};
