import { createClient, withConnection } from "./data-client.mjs";

const screen = document.querySelector("#screen");
const index = document.querySelector("#index");
const status = document.querySelector("#status");
const local = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
};
const el = (tag, text, parent) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
};
function link(parent, title, href) { const node = el("a", title, parent); node.href = href; return node; }
function button(parent, title, action) {
  const node = el("button", title, parent);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}
const api = createClient();

function block(parent, data) {
  switch (data.type) {
    case "text": el("p", data.text, parent); break;
    case "code":
    case "diagram": el("code", data.text, el("pre", undefined, parent)); break;
    case "reveal": {
      const details = el("details", undefined, parent);
      el("summary", data.label, details);
      el("p", data.text, details);
      break;
    }
    case "table": {
      const table = el("table", undefined, parent);
      const header = el("tr", undefined, el("thead", undefined, table));
      for (const value of data.headers) el("th", value, header).scope = "col";
      const body = el("tbody", undefined, table);
      for (const row of data.rows) {
        const tr = el("tr", undefined, body);
        for (const value of row) el("td", value, tr);
      }
      break;
    }
    case "image": {
      const url = new URL(data.src, location.origin);
      if (url.protocol === "https:" || url.origin === location.origin) {
        const image = el("img", undefined, parent);
        image.src = url.href;
        image.alt = data.alt ?? "";
        image.loading = "lazy";
        image.referrerPolicy = "no-referrer";
      }
      break;
    }
  }
}

const theme = local.get("learning.theme");
if (theme) document.documentElement.dataset.theme = theme;
document.querySelector("#theme").addEventListener("click", () => {
  const root = document.documentElement;
  const current = root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  root.dataset.theme = current === "dark" ? "light" : "dark";
  local.set("learning.theme", root.dataset.theme);
});

async function catalog() {
  const data = await api("/api/catalog");
  el("h1", "Suas aulas", screen);
  if (data.resume && data.published.includes(data.resume.lesson)) {
    link(screen, "Retomar de onde parei", `?aula=${data.resume.lesson}#${data.resume.topicId}`).className = "resume";
  }
  if (data.next && !data.published.includes(data.next.lesson)) el("p", data.next.text, screen);
  const list = el("ul", undefined, screen);
  list.className = "lesson-list";
  for (const number of data.published) {
    const item = data.schedule?.find(value => value.lesson === number);
    link(el("li", undefined, list), item ? `Aula ${number} · ${item.title}` : `Aula ${number}`, `?aula=${number}`);
  }
  if (!data.published.length) el("p", "Aguardando publicação pelo professor.", screen);
}

async function reader(number) {
  const endpoint = `/api/lessons/${number}`;
  const { lesson, attempt, assessment, resume, version: originalVersion } = await api(endpoint);
  const key = `learning.draft.${lesson.lessonId}.${lesson.revision}`;
  const recover = local.get(key);
  let version = originalVersion;
  const compatible = recover?.version === version || (!version && recover?.version === null);
  let answers = { ...(attempt?.answers ?? {}), ...(!attempt?.submittedAt && compatible ? recover?.answers : {}) };
  const visited = new Set([...(attempt?.visited ?? []), ...(!attempt?.submittedAt && compatible ? recover?.visited ?? [] : [])]);
  let locked = !!attempt?.submittedAt;
  let timer;
  let changed = 0;
  let saved = 0;
  let queue = Promise.resolve();
  const cache = () => local.set(key, { version, answers, visited: [...visited] });
  function save(submit = false) {
    clearTimeout(timer);
    const action = queue.then(async () => {
      if (locked || (!submit && changed === saved)) return;
      const revision = changed;
      const payload = { version, revision: lesson.revision, answers, visited: [...visited], submit };
      status.textContent = "Salvando…";
      try {
        const result = await api(endpoint + "/draft", payload);
        version = result.version;
        saved = revision;
        if (result.attempt.submittedAt) {
          locked = true;
          local.set(key, null);
          location.reload();
          return;
        }
        cache();
        status.textContent = "Salvo no servidor.";
      } catch (error) {
        status.textContent = `Salvamento pendente. ${error.message}`;
        throw error;
      }
    });
    queue = action.catch(() => {});
    return action;
  }
  function edit() {
    if (locked) return;
    changed++;
    cache();
    status.textContent = "Rascunho salvo neste navegador. Sincronizando…";
    clearTimeout(timer);
    timer = setTimeout(() => save().catch(() => {}), 900);
  }
  if (recover && !compatible && !locked) {
    const recoverButton = button(screen, "Recuperar rascunho deste navegador", () => {
      answers = { ...recover.answers };
      for (const topic of recover.visited) visited.add(topic);
      edit();
      recoverButton.remove();
      if (location.hash === "#exercicios") exercises();
    });
  } else if (recover && !locked) edit();
  addEventListener("online", () => save().catch(() => {}));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") save().catch(() => {});
  });

  document.querySelector("#outline").hidden = false;
  const topics = document.querySelector("#topics");
  const compact = matchMedia("(max-width: 700px)");
  topics.open = !compact.matches;
  compact.addEventListener("change", event => { topics.open = !event.matches; });
  index.addEventListener("click", event => {
    if (compact.matches && event.target.closest("a[href^='#']")) topics.open = false;
  });
  link(index, "Todas as aulas", "./");
  const nav = new Map(lesson.topics.map(topic => [topic.id, link(index, topic.title, `#${topic.id}`)]));
  nav.set("exercicios", link(index, "Exercícios", "#exercicios"));
  el("p", `Aula ${lesson.number}${lesson.minutes ? ` · ${lesson.minutes} min` : ""}`, screen);
  el("h1", lesson.title, screen);
  const progress = el("progress", undefined, screen);
  progress.setAttribute("aria-label", "Progresso da leitura");
  progress.max = lesson.topics.length;
  const progressLabel = el("p", undefined, screen);
  const pane = el("section", undefined, screen);
  function highlight(id) {
    for (const [name, node] of nav) {
      if (name === id) node.setAttribute("aria-current", "location");
      else node.removeAttribute("aria-current");
    }
    progress.value = visited.size;
    progressLabel.textContent = `${visited.size} de ${lesson.topics.length} tópicos visitados`;
  }
  function exercises() {
    pane.replaceChildren();
    el("h2", "Exercícios finais", pane);
    if (locked) {
      el("p", assessment ? `Avaliada · ${assessment.grade.earned}/${assessment.grade.possible}` :
        "Entregue. Solicite a correção no chat do professor.", pane);
      if (assessment?.feedback) el("p", assessment.feedback, pane);
    }
    for (const ex of lesson.exercises) {
      const group = el("fieldset", undefined, pane);
      el("legend", ex.prompt, group);
      group.disabled = locked;
      if (ex.type === "text") {
        const input = el("textarea", undefined, group);
        input.setAttribute("aria-label", ex.prompt);
        input.maxLength = 12000;
        input.value = answers[ex.id] ?? "";
        input.addEventListener("input", () => { answers[ex.id] = input.value; edit(); });
      } else {
        for (const option of ex.options) {
          const label = el("label", undefined, group);
          const input = el("input", undefined, label);
          input.type = ex.type === "single" ? "radio" : "checkbox";
          input.name = ex.id;
          input.checked = ex.type === "single" ? answers[ex.id] === option.id : (answers[ex.id] ?? []).includes(option.id);
          input.addEventListener("change", () => {
            if (ex.type === "single") answers[ex.id] = option.id;
            else {
              const selected = new Set(answers[ex.id] ?? []);
              if (input.checked) selected.add(option.id); else selected.delete(option.id);
              answers[ex.id] = [...selected];
            }
            edit();
          });
          label.append(" ", option.label);
        }
      }
    }
    if (!locked) button(pane, "Revisar antes de entregar", review);
    highlight("exercicios");
  }
  function review() {
    if (lesson.exercises.some(ex => typeof answers[ex.id] === "string" ? !answers[ex.id].trim() : !answers[ex.id]?.length)) {
      status.textContent = "Responda a todos os exercícios antes da entrega.";
      return;
    }
    pane.replaceChildren();
    el("h2", "Revise suas respostas", pane);
    for (const ex of lesson.exercises) {
      el("h3", ex.prompt, pane);
      const value = answers[ex.id];
      el("p", ex.type === "text" ? value : [value].flat().map(id => ex.options.find(opt => opt.id === id).label).join(", "), pane);
    }
    const actions = el("div", undefined, pane);
    actions.className = "actions";
    const back = button(actions, "Voltar e editar", exercises);
    const submit = button(actions, "Entregar ao professor", () => {
      submit.disabled = back.disabled = true;
      save(true).catch(() => { submit.disabled = back.disabled = false; });
    });
  }
  function navigate() {
    const id = location.hash.slice(1);
    if (id === "exercicios") return exercises();
    const position = Math.max(0, lesson.topics.findIndex(topic => topic.id === id));
    const topic = lesson.topics[position];
    pane.replaceChildren();
    el("h2", topic.title, pane);
    for (const item of topic.blocks) block(pane, item);
    const actions = el("div", undefined, pane);
    actions.className = "actions";
    if (position > 0) link(actions, "Tópico anterior", `#${lesson.topics[position - 1].id}`);
    link(actions, position + 1 === lesson.topics.length ? "Ir aos exercícios" : "Próximo tópico",
      `#${lesson.topics[position + 1]?.id ?? "exercicios"}`);
    const bookmark = button(actions, "Marcar este tópico", async () => {
      bookmark.disabled = true;
      try { await api(endpoint + "/bookmark", { topicId: topic.id }); status.textContent = "Marcador salvo no Following."; }
      catch (error) { status.textContent = error.message; }
      finally { bookmark.disabled = false; }
    });
    if (!visited.has(topic.id)) { visited.add(topic.id); edit(); }
    highlight(topic.id);
  }
  if (!location.hash && resume?.lesson === number) link(screen, "Retomar tópico marcado", `#${resume.topicId}`);
  addEventListener("hashchange", () => {
    navigate();
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  });
  navigate();
}

const number = Number(new URLSearchParams(location.search).get("aula"));
withConnection(() => number ? reader(number) : catalog(), status);
