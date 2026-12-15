/* 미리 보기 전용: 색감과 글꼴을 눌러서 바꿔 본다. 주소 끝에 ?look=2&font=b 처럼 붙여도 된다. */
(function () {
  var root = document.documentElement, bar = document.getElementById('lookbar');
  function set(attr, k, base) {
    if (k === base) root.removeAttribute('data-' + attr); else root.setAttribute('data-' + attr, k);
    Array.prototype.forEach.call(bar.querySelectorAll('button[data-' + attr + ']'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-' + attr) === k)); });
  }
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-look')) set('look', b.getAttribute('data-look'), '1'); else set('font', b.getAttribute('data-font'), 'a');
  });
  var m = /[?&]look=([123])/.exec(location.search), f = /[?&]font=([abc])/.exec(location.search);
  set('look', m ? m[1] : '2', '1');
  set('font', f ? f[1] : 'a', 'a');
})();
