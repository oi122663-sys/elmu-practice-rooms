// 점검: 함수마다 짧은 지문을 찍는다. 보관해 둔 글과 어느 함수가 다른지 찾을 때만 손으로 돌린다. 아무것도 바꾸지 않는다.
function fingerprintEach() {
  var g = globalThis, out = [];
  Object.getOwnPropertyNames(g).filter(function (k) {
    return typeof g[k] === 'function' && /^[a-z][A-Za-z0-9]*_?$/.test(k) && !/\[native code\]/.test(Function.prototype.toString.call(g[k]));
  }).sort().forEach(function (k) {
    var src = Function.prototype.toString.call(g[k]).replace(/\s+/g, '');
    var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, src, Utilities.Charset.UTF_8);
    out.push(k + ':' + src.length + ':' + raw.slice(0, 3).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''));
  });
  console.log(out.join(' '));
  return out;
}
