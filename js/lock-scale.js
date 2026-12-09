(function () {
  // iOS Safari는 user-scalable을 무시한다. 두 손가락 확대는 여기서 취소한다.
  function block(event) {
    event.preventDefault();
  }
  document.addEventListener("gesturestart", block, { passive: false });
  document.addEventListener("gesturechange", block, { passive: false });
  document.addEventListener("touchmove", function (event) {
    if (event.touches && event.touches.length > 1) block(event);
  }, { passive: false });
})();
