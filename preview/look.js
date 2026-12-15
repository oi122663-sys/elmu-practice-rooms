/* 미리 보기 전용: 색감 세 가지를 눌러서 바꿔 본다. 주소 끝에 ?look=2 처럼 붙여도 된다. */
(function () {
  var root = document.documentElement, bar = document.getElementById('lookbar');
  function set(k) {
    if (k === '1') root.removeAttribute('data-look'); else root.setAttribute('data-look', k);
    Array.prototype.forEach.call(bar.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-look') === k)); });
  }
  bar.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) set(b.getAttribute('data-look')); });
  var m = /[?&]look=([123])/.exec(location.search);
  if (m) set(m[1]);
})();
