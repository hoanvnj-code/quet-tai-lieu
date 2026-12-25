// Runs the image work off the main thread so the page stays responsive.
importScripts('core.js');
onmessage = e => {
  const { n, op, m } = e.data;
  try {
    const r = Core.jobs[op](m);
    postMessage({ n, r }, r.d ? [r.d.buffer] : []);
  } catch (err) { postMessage({ n, err: String(err && err.message || err) }); }
};
