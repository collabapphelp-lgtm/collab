/**
 * A page with one <video> tag, for uploaded videos. It shows the first frame as a preview,
 * plays inline with the normal controls (full screen included), and reports the video's
 * shape so the card can size itself to it.
 */
export function videoHtml(url: string) {
  // "#t=0.1" makes iOS draw the first frame instead of a black box before play.
  const src = JSON.stringify(url.includes('#') ? url : `${url}#t=0.1`);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:contain;background:#000}</style></head><body><video id="v" controls playsinline webkit-playsinline preload="metadata"></video><script>var v=document.getElementById('v');v.src=${src};v.addEventListener('loadedmetadata',function(){if(window.ReactNativeWebView&&v.videoWidth&&v.videoHeight)window.ReactNativeWebView.postMessage(JSON.stringify({w:v.videoWidth,h:v.videoHeight}))});v.addEventListener('play',function(){if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage('"play"')});</script></body></html>`;
}

/** Wide videos show at their own shape; tall phone videos are capped so one doesn't fill the whole screen. */
export function videoAspect(w?: number, h?: number) {
  if (!w || !h) return 4 / 5;
  return Math.max(4 / 5, Math.min(16 / 9, w / h));
}
