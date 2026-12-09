import { handleApi } from "./api.mjs";
import { store } from "./storage.mjs";

const pages = typeof document !== "undefined" && document.documentElement.dataset.host === "github-pages";
const sessionKey = "curso-openai.github-session";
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

function session(token) {
  try {
    if (token === undefined) return sessionStorage.getItem(sessionKey);
    if (token) sessionStorage.setItem(sessionKey, token);
    else sessionStorage.removeItem(sessionKey);
  } catch { return null; }
}

export async function withConnection(start, status) {
  if (!pages) {
    try { await start(); } catch (error) { status.textContent = error.message; }
    return;
  }
  const form = document.querySelector("#connect");
  const input = document.querySelector("#github-token");
  const connect = form.querySelector("button");
  const disconnect = document.querySelector("#disconnect");

  async function open(token) {
    status.textContent = "Conectando ao GitHub…";
    const candidate = browserConnection(token);
    try { await candidate.check(); }
    catch (error) {
      session("");
      form.hidden = false;
      status.textContent = error.message;
      return;
    }
    connection = candidate;
    session(token);
    form.hidden = true;
    disconnect.hidden = false;
    status.textContent = "";
    try { await start(); } catch (error) { status.textContent = error.message; }
  }

  disconnect.addEventListener("click", () => {
    session("");
    location.reload();
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const token = input.value.trim();
    if (!token || connect.disabled) return;
    input.value = "";
    connect.disabled = true;
    try { await open(token); } finally { connect.disabled = false; }
  });
  const token = session();
  if (token) await open(token);
  else form.hidden = false;
}
