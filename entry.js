const link = document.querySelector("#open-course");
const lesson = new URLSearchParams(location.search).get("aula");
if (lesson && /^(?:[1-9][0-9]?|100)$/.test(lesson)) {
  const target = new URL(link.href);
  target.searchParams.set("aula", lesson);
  if (/^#[a-z0-9-]+$/.test(location.hash)) target.hash = location.hash;
  link.href = target.href;
  link.textContent = `Abrir aula ${lesson}`;
}
