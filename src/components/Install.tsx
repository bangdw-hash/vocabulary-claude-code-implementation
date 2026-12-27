import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// 이벤트는 화면이 그려지기 전에 올 수 있으므로 모듈에서 먼저 받아 둔다.
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallEvent; notify(); });
addEventListener("appinstalled", () => { deferred = null; notify(); });

/** 홈 화면 설치 안내. 설치된 앱에서는 표시하지 않는다. */
export function Install() {
  const [, render] = useState(0);
  useEffect(() => {
    const f = () => render((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);

  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (standalone) return null;

  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua);
  const android = /Android/.test(ua);
  if (/KAKAOTALK/i.test(ua)) {
    return (
      <div className="notice install">
        <b>카카오톡 안에서는 설치할 수 없습니다.</b>
        <button className="primary big" onClick={() => { location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(location.href); }}>
          {ios ? "Safari" : "Chrome 등 기본 브라우저"}로 열기
        </button>
      </div>
    );
  }
  if (deferred) {
    return (
      <div className="notice install">
        <button className="primary big" onClick={async () => { await deferred?.prompt(); deferred = null; notify(); }}>휴대폰에 앱 설치</button>
      </div>
    );
  }
  if (ios) return <div className="notice install"><b>설치:</b> Safari 공유 버튼(□↑) → '홈 화면에 추가'</div>;
  if (android) return <div className="notice install"><b>설치:</b> Chrome 메뉴(⋮) → '앱 설치' 또는 '홈 화면에 추가'</div>;
  return null;
}
