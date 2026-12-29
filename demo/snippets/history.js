const trim = (now) => {
  while (
    timeline.length &&
    (bytes > 60000000 ||
      now - timeline[0].at >
        3600000)
  ) {
    const item = timeline.shift();
    bytes -= item.size;
    index = Math.max(0, index - 1);
    if (item.url)
      URL.revokeObjectURL(
        item.url,
      );
  }
};
