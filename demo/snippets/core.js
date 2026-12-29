const clip = (text, max = 12) => {
  let out = '';
  for (const w of text.split(/\s+/)) {
    if (
      out &&
      (out + ' ' + w).length > max
    )
      break;
    out = (out ? out + ' ' : '') + w;
  }
  return out.length > max + 2
    ? out.slice(0, max) + '…'
    : out;
};
