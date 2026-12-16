import { handleApi } from "./api.mjs";
import { store } from "./storage.mjs";

const pages = typeof document !== "undefined" && document.documentElement.dataset.host === "github-pages";
const sessionKey = "curso-openai.github-session";
const rememberedKey = "curso-openai.github-remembered";
const courseRepo = "GabrielSpina/Curso_OpenAI_dados";
const followingRepo = "GabrielSpina/following-app-dados";
let connection;

export function browserConnection(token, fetchImpl = fetch) {
  async function request(method, repo, path, payload) {
    const response = await fetchImpl(`https://api.github.com/repos/${repo}/contents/${path}${method === "GET" ? "?ref=main" : ""}`, {
      method,
      cache: "no-store",
      redirect: "error",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json",
        ...(payload ? { "content-type": "application/json" } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {})
    });
    if (!response.ok) {
      const errors = { 401: "Token inválido ou expirado.", 403: "Acesso recusado. Verifique permissões ou limites do GitHub.",
        404: "Arquivo ou repositório indisponível para este token.", 409: "O arquivo foi atualizado. Reabra a aula.",
        422: "O GitHub rejeitou a gravação. Verifique permissões e versão do arquivo." };
      throw Object.assign(new Error(errors[response.status] ?? `GitHub HTTP ${response.status}`), { status: response.status });
    }
    return response.json();
  }
  const storage = store(courseRepo, request);
  const following = store(followingRepo, request);
  return {
    async check() {
      await Promise.all([storage.get("AGENTS.md"), following.get("estudos.json")]);
    },
    api(path, payload) {
      return handleApi({
        method: payload ? "PUT" : "GET", url: new URL(path, "https://curso-openai.invalid"),
        readBody: async () => payload, storage, following, reply: (_status, value) => value
      });
    }
  };
}

export function createClient() {
  if (pages) return (path, payload) => connection.api(path, payload);
  return async (path, payload) => {
    const response = await fetch(path, payload && {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  };
}

function storedToken(storageName, key) {
  try {
    return globalThis[storageName].getItem(key);
  } catch { return null; }
}

function saveToken(storageName, key, token) {
  try {
    const storage = globalThis[storageName];
    if (token) storage.setItem(key, token);
    else storage.removeItem(key);
    return true;
  } catch { return false; }
}

export async function withConnection(start, status) {
  if (!pages) {
    try { await start(); } catch (error) { status.textContent = error.message; }
    return;
  }
  const form = document.querySelector("#connect");
  const input = document.querySelector("#github-token");
  const remember = document.querySelector("#remember-login");
  const connect = form.querySelector("button");
  const disconnect = document.querySelector("#disconnect");

  async function open(token, rememberLogin) {
    status.textContent = "Conectando ao GitHub…";
    const candidate = browserConnection(token);
    try { await candidate.check(); }
    catch (error) {
      if (error.status === 401) {
        saveToken("sessionStorage", sessionKey, "");
        saveToken("localStorage", rememberedKey, "");
      }
      form.hidden = false;
      status.textContent = error.message;
      return;
    }
    connection = candidate;
    saveToken("sessionStorage", sessionKey, token);
    const remembered = saveToken("localStorage", rememberedKey, rememberLogin ? token : "");
    form.hidden = true;
    disconnect.hidden = false;
    status.textContent = "";
    try { await start(); } catch (error) { status.textContent = error.message; }
    if (rememberLogin && !remembered && !status.textContent) {
      status.textContent = "O navegador bloqueou o armazenamento. O login vale para esta sessão.";
    }
  }

  disconnect.addEventListener("click", () => {
    saveToken("sessionStorage", sessionKey, "");
    saveToken("localStorage", rememberedKey, "");
    location.reload();
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const token = input.value.trim();
    if (!token || connect.disabled) return;
    input.value = "";
    connect.disabled = true;
    try { await open(token, remember.checked); } finally { connect.disabled = false; }
  });
  const remembered = storedToken("localStorage", rememberedKey);
  const token = storedToken("sessionStorage", sessionKey) || remembered;
  if (token) await open(token, token === remembered);
  else form.hidden = false;
}
