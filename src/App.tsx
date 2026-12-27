import type { Session } from "@supabase/supabase-js";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Install } from "./components/Install";
import { Pair } from "./components/Pair";
import { Card, configured, deleteCard, listCards, saveCard, sentenceOf, supabase } from "./lib/data";
import { download, toCsv } from "./lib/export";
import { localDelete, localImport, localList } from "./lib/local";
import { Editor, Prefill } from "./pages/Editor";
import { Lookup } from "./pages/Lookup";
import { Review } from "./pages/Review";

/** 휴대폰 공유 메뉴(Web Share Target)로 들어온 값을 로그인 전후에 걸쳐 보관한다. */
function captureShare() {
  const q = new URLSearchParams(location.search);
  const title = q.get("title") ?? "";
  const text = q.get("text") ?? "";
  let url = q.get("url") ?? "";
  let expression = q.get("expression") ?? "";
  if (!title && !text && !url && !expression) return;
  url ||= text.match(/https?:\/\/\S+/)?.[0] ?? "";
  let sentence = text.replace(url, "").trim().replace(/^["“]([\s\S]*)["”]$/, "$1").slice(0, 600); // Chrome 은 선택한 글을 따옴표로 감싸 보낸다
  // 단어나 짧은 구만 공유한 경우에는 문장이 아니라 대상 표현으로 넣는다.
  if (!expression && sentence.split(/\s+/).length <= 4 && !/[.!?]["'”’)]*$/.test(sentence)) [expression, sentence] = [sentence, ""];
  const prefill: Prefill = { expression: expression.slice(0, 120), sentence, source_title: title.slice(0, 300), source_url: url.slice(0, 2000) };
  sessionStorage.setItem("vocab-share", JSON.stringify(prefill));
  history.replaceState(null, "", location.pathname + "#/new");
}
captureShare();

const takeShare = (): Prefill | undefined => {
  const raw = sessionStorage.getItem("vocab-share");
  return raw ? JSON.parse(raw) : undefined;
};

function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const [, page = "", id = ""] = hash.split("/");
  return { page, id };
}
const go = (path: string) => { location.hash = "/" + path; };

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signup, setSignup] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage("");
    const redirectTo = location.origin + location.pathname;
    let { data, error } = signup
      ? await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } })
      : await supabase.auth.signInWithPassword({ email, password });
    // 이미 가입된 계정이면 같은 비밀번호로 바로 로그인한다.
    if (signup && error?.message === "User already registered") {
      setSignup(false);
      ({ data, error } = await supabase.auth.signInWithPassword({ email, password }));
    }
    if (error) setMessage(error.message === "Invalid login credentials" ? "이메일 또는 비밀번호가 맞지 않습니다."
      : error.message === "Email not confirmed" ? "메일함에서 확인 링크를 먼저 눌러 주십시오." : error.message);
    else if (signup && !data.session) setMessage("확인 메일을 보냈습니다. 메일의 링크를 누른 뒤(오류 화면이 보여도 인증은 됩니다) 이 앱으로 돌아와 로그인해 주십시오.");
  }

  return (
    <main>
      <a href="#/">← 로그인 없이 사용</a>
      <h1>기기 간 동기화 로그인</h1>
      <p className="muted">로그인하면 서버에 저장된 카드를 사용합니다. 이 기기에만 저장한 카드는 자동으로 옮겨지지 않습니다.</p>
      <form onSubmit={submit}>
        <label>이메일<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>비밀번호<input type="password" autoComplete={signup ? "new-password" : "current-password"} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="primary big">{signup ? "가입" : "로그인"}</button>
      </form>
      <button className="link" onClick={() => { setSignup(!signup); setMessage(""); }}>{signup ? "로그인으로 돌아가기" : "처음 사용하십니까? 가입"}</button>
      {message && <div className="notice">{message}</div>}
    </main>
  );
}

function List({ cards }: { cards: Card[] }) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [source, setSource] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const tags = [...new Set(cards.flatMap((c) => c.tags))].sort();
  const sources = [...new Set(cards.map((c) => c.source_title).filter(Boolean))].sort();
  const needle = q.trim().toLowerCase();
  const shown = cards.filter((c) =>
    (!tag || c.tags.includes(tag)) &&
    (!source || c.source_title === source) &&
    (!dueOnly || new Date(c.due_at) <= new Date()) &&
    (!needle || [c.expression, c.lemma, c.meaning_ko, ...c.sentences.flatMap((s) => [s.en, s.ko])].some((s) => s.toLowerCase().includes(needle))));

  return (
    <section>
      <input type="search" placeholder="표현·뜻·문장 검색" aria-label="검색" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row">
        <select aria-label="태그" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">모든 태그</option>{tags.map((t) => <option key={t}>{t}</option>)}</select>
        <select aria-label="출처" value={source} onChange={(e) => setSource(e.target.value)}><option value="">모든 출처</option>{sources.map((t) => <option key={t}>{t}</option>)}</select>
        <label className="check"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> 복습 예정</label>
      </div>
      {!shown.length && <p className="muted">{cards.length ? "조건에 맞는 카드가 없습니다." : "저장한 카드가 없습니다. '+ 새 카드'로 시작해 주십시오."}</p>}
      <ul className="cards">
        {shown.map((c) => (
          <li key={c.id}>
            <button onClick={() => go("card/" + c.id)}>
              <b>{c.expression}</b> <span>{c.meaning_ko}</span>
              <small className="muted">{sentenceOf(c, "context").en}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Detail({ card, cards, reload }: { card: Card; cards: Card[]; reload: () => Promise<void> }) {
  const [error, setError] = useState("");
  const same = cards.filter((c) => c.id !== card.id && c.lemma.toLowerCase() === card.lemma.toLowerCase());
  async function remove() {
    if (!confirm(`'${card.expression}' 카드를 삭제하시겠습니까? `)) return;
    try {
      await deleteCard(card.id);
      await reload();
      go("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section>
      <h2>{card.expression}</h2>
      <p><b>{card.meaning_ko}</b> <span className="muted">{card.part_of_speech} · 표제어 {card.lemma}</span></p>
      <p className="muted">단어나 구를 누르거나 드래그하면 대응하는 해석이 강조됩니다.</p>
      <Pair key={card.id + "c"} row={sentenceOf(card, "context")} />
      <Pair key={card.id + "g"} row={sentenceOf(card, "generated")} />
      {(card.source_title || card.source_url) && (
        <p className="muted">현장 문장 출처: {card.source_title}{" "}
          {/^https?:\/\//i.test(card.source_url) && <a href={card.source_url} target="_blank" rel="noreferrer">원문 열기</a>}
        </p>
      )}
      {card.tags.length > 0 && <p className="muted">태그: {card.tags.join(", ")}</p>}
      {same.length > 0 && <p>같은 표제어: {same.map((c) => <button className="link" key={c.id} onClick={() => go("card/" + c.id)}>{c.meaning_ko}</button>)}</p>}
      <p className="muted">다음 복습: {new Date(card.due_at).toLocaleString("ko-KR")}</p>
      {error && <div className="notice error">{error}</div>}
      <div className="row">
        <button onClick={() => go("edit/" + card.id)}>수정</button>
        <button className="danger" onClick={remove}>삭제</button>
      </div>
    </section>
  );
}

function Settings({ cards, email, reload }: { cards: Card[]; email?: string; reload: () => Promise<void> }) {
  const [message, setMessage] = useState("");
  async function restore(file?: File) {
    if (!file) return;
    try {
      const count = localImport(await file.text());
      await reload();
      setMessage(`${count}건을 불러왔습니다.`);
    } catch (e) {
      setMessage("불러오지 못했습니다: " + (e as Error).message);
    }
  }
  const stamp = new Date().toISOString().slice(0, 10);
  return (
    <section>
      <h2>휴대폰에 설치</h2>
      <Install />
      <ul>
        <li>Android(Chrome): 메뉴(⋮)에서 '앱 설치' 또는 '홈 화면에 추가'를 누릅니다. 설치 후에는 공유 메뉴에서 '문맥 단어장'을 선택해 문장을 보낼 수 있습니다.</li>
        <li>iPhone·iPad(Safari): 공유 버튼에서 '홈 화면에 추가'를 누릅니다. iOS는 공유 메뉴로 받기를 지원하지 않으므로 복사하여 붙여 넣습니다.</li>
      </ul>
      <p className="muted">이 앱은 인터넷 연결이 필요합니다. 오프라인 저장은 지원하지 않습니다.</p>
      <h2>PC 오른쪽 클릭 저장 (Chrome·Edge)</h2>
      <p><a href="./extension.zip" download>확장 프로그램 내려받기</a></p>
      <ol>
        <li>압축을 풉니다.</li>
        <li>주소창에 chrome://extensions 를 입력하고 '개발자 모드'를 켭니다.</li>
        <li>'압축해제된 확장 프로그램을 로드합니다'에서 압축을 푼 폴더를 선택합니다.</li>
      </ol>
      <p className="muted">단어를 선택하고 오른쪽 클릭하여 '문맥 단어장에 저장'을 누르면 단어와 문장이 입력됩니다.</p>
      <h2>데이터 내보내기</h2>
      <div className="row">
        <button onClick={() => download(`vocabulary-${stamp}.json`, JSON.stringify(cards, null, 2), "application/json")}>JSON</button>
        <button onClick={() => download(`vocabulary-${stamp}.csv`, toCsv(cards), "text/csv;charset=utf-8")}>CSV(엑셀)</button>
      </div>
      {email === undefined ? (
        <>
          <p className="muted">카드는 이 기기에만 저장됩니다. 앱 데이터를 지우거나 기기를 바꾸면 사라지므로 가끔 JSON으로 내보내 두십시오.</p>
          <label>백업 불러오기(JSON)<input type="file" accept=".json,application/json" onChange={(e) => restore(e.target.files?.[0])} /></label>
          {message && <div className="notice">{message}</div>}
          <h2>기기 간 동기화 (선택)</h2>
          <button onClick={() => go("login")}>로그인</button>
        </>
      ) : (
        <>
          <h2>계정</h2>
          <p>{email}</p>
          <button onClick={() => supabase.auth.signOut({ scope: "local" })}>이 기기에서 로그아웃</button>
        </>
      )}
    </section>
  );
}

/** 로그인 전에 이 기기에 저장한 카드를 계정으로 옮긴다. 복습 단계는 처음부터 시작한다. */
function MoveLocal({ reload }: { reload: () => Promise<void> }) {
  const [count, setCount] = useState(() => localList().length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!count) return null;
  async function move() {
    setBusy(true);
    setError("");
    try {
      for (const { id, sentences, box: _b, due_at: _d, last_reviewed_at: _l, created_at: _c, updated_at: _u, ...card } of localList()) {
        await saveCard(card, sentences);
        localDelete(id); // 올라간 것만 지워 중간에 실패해도 중복되지 않게 한다.
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setCount(localList().length);
    setBusy(false);
    await reload();
  }
  return (
    <div className="notice">
      이 기기에만 저장된 카드가 {count}건 있습니다. <button disabled={busy} onClick={move}>{busy ? "옮기는 중…" : "계정으로 옮기기"}</button>
      {error && <p>옮기지 못했습니다: {error}</p>}
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState("");
  const route = useRoute();
  const userId = session?.user.id;

  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const reload = useCallback(async () => {
    try {
      setCards(await listCards());
      setError("");
    } catch (e) {
      setError("목록을 불러오지 못했습니다: " + (e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (session === undefined) return;
    setCards(null);
    void reload();
    if (!userId) {
      void navigator.storage?.persist?.(); // 저장 공간이 부족해도 브라우저가 지우지 않도록 요청
      return;
    }
    // 다른 기기의 변경: 실시간 알림 + 화면 복귀 + 온라인 복귀
    let timer = 0;
    const later = () => { clearTimeout(timer); timer = window.setTimeout(reload, 400); };
    const channel = supabase.channel("vocab-cards")
      .on("postgres_changes", { event: "*", schema: "public", table: "vocab_cards" }, later)
      .on("system", {}, later) // 구독 준비가 끝나기 전의 변경을 놓치지 않도록 다시 읽는다
      .subscribe();
    const visible = () => document.visibilityState === "visible" && later();
    document.addEventListener("visibilitychange", visible);
    addEventListener("online", later);
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", visible);
      removeEventListener("online", later);
    };
  }, [userId, reload, session === undefined]);

  if (!configured) {
    return <main><h1>설정 필요</h1><p>.env 파일에 VITE_SUPABASE_URL과 VITE_SUPABASE_PUBLISHABLE_KEY를 입력한 뒤 다시 빌드해 주십시오. 절차는 README에 있습니다.</p></main>;
  }
  if (session === undefined) return <main>불러오는 중…</main>;
  if (!session && route.page === "login") return <Login />;
  if (session && route.page === "login") go("");

  const card = cards?.find((c) => c.id === route.id);
  const saved = async (id: string) => {
    sessionStorage.removeItem("vocab-share");
    await reload();
    go("card/" + id);
  };
  const cancel = () => { sessionStorage.removeItem("vocab-share"); go(card ? "card/" + card.id : ""); };

  return (
    <main>
      <nav>
        <a href="#/" aria-current={route.page === "" ? "page" : undefined}>카드</a>
        <a href="#/new" aria-current={route.page === "new" ? "page" : undefined}>+ 새 카드</a>
        <a href="#/dict" aria-current={route.page === "dict" ? "page" : undefined}>한→영</a>
        <a href="#/review" aria-current={route.page === "review" ? "page" : undefined}>복습</a>
        <a href="#/settings" aria-current={route.page === "settings" ? "page" : undefined}>설정</a>
      </nav>
      {route.page === "" && <Install />}
      {session && route.page === "" && <MoveLocal reload={reload} />}
      {error && <div className="notice error">{error} <button onClick={reload}>다시 시도</button></div>}
      {!cards ? <p>불러오는 중…</p>
        : route.page === "new" ? <Editor key="new" prefill={takeShare()} cards={cards} onSaved={saved} onCancel={cancel} onOpen={(id) => go("card/" + id)} />
        : route.page === "edit" && card ? <Editor key={card.id} card={card} cards={cards} onSaved={saved} onCancel={cancel} onOpen={(id) => go("card/" + id)} />
        : route.page === "card" && card ? <Detail card={card} cards={cards} reload={reload} />
        : route.page === "dict" ? <Lookup cards={cards} onPick={(expression, meaning_ko) => { sessionStorage.setItem("vocab-share", JSON.stringify({ expression, meaning_ko })); go("new"); }} />
        : route.page === "review" ? <Review cards={cards} onReviewed={reload} />
        : route.page === "settings" ? <Settings cards={cards} email={session ? session.user.email ?? "" : undefined} reload={reload} />
        : <List cards={cards} />}
    </main>
  );
}
