// Permission Manager: the loader. This is the readable source of the bookmark.
// The bookmark itself is this code on ONE line with "javascript:" in front (see index.html and README.md; run-tests.js checks that they match).
// It adds a <script> tag for the app on jsDelivr (@1 is the newest v1.x.y tag). Control Center's CSP allows cdn.jsdelivr.net in script-src.
// ?t= stops the browser serving a stale copy. The loader does nothing else: every check lives in permission-manager.js,
// so the app can be fixed without anyone re-installing the bookmark.
(function(){if(window.__ipmLoading)return;window.__ipmLoading=1;var s=document.createElement('script');
s.src='https://cdn.jsdelivr.net/gh/Matthewveal-ir/inriver-permission-manager@1/permission-manager.js?t='+Date.now();
s.onload=function(){window.__ipmLoading=0};s.onerror=function(){window.__ipmLoading=0;
alert('Permission Manager could not load from cdn.jsdelivr.net')};document.head.appendChild(s)})()
