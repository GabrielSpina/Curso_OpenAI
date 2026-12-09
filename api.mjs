import { assert, attemptPath, courseOf, lessonPath, prepareAttempt, updateFollowing,
  validateLesson, visibleLesson } from "./domain.mjs";

const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

export async function handleApi({ method, url, readBody, storage, following, reply }) {
  if (method === "GET" && url.pathname === "/api/following") {
    return reply(200, (await following.get("estudos.json")).data);
  }
  if (method === "GET" && url.pathname === "/api/catalog") {
    const [catalog, { data }] = await Promise.all([storage.list("lessons"), following.get("estudos.json")]);
    const course = courseOf(data);
    return reply(200, { published: catalog.filter(file => /^\d+\.json$/.test(file.name))
      .map(file => Number(file.name.split(".")[0])).sort((a, b) => a - b), next: course.next,
    resume: course.resume, schedule: course.schedule, baseline: course.baseline, entries: course.entries,
    total: course.total });
  }
  const match = /^\/api\/lessons\/(\d{1,3})(?:\/(draft|bookmark))?$/.exec(url.pathname);
  assert(match && Number(match[1]) > 0 && Number(match[1]) <= 100, "Página não encontrada.", 404);
  const number = Number(match[1]);
  const lesson = validateLesson((await storage.get(lessonPath(number))).data, number);
  if (method === "GET" && !match[2]) {
    const [record, { data }] = await Promise.all([
      storage.get(attemptPath(number), true), following.get("estudos.json")
    ]);
    const course = courseOf(data);
    const assessment = course.entries.find(entry => entry.id === record?.data.id && entry.progress === "complete");
    const result = assessment && (await storage.get(`evaluations/gabriel/${number}.json`, true))?.data;
    return reply(200, { lesson: visibleLesson(lesson), attempt: record?.data, version: record?.sha ?? null,
      resume: course.resume, assessment: assessment ? { grade: assessment.grade, feedback: result?.feedback } : null });
  }
  assert(method === "PUT" && match[2], "Método inválido.", 405);
  const input = await readBody();
  assert(input && typeof input === "object", "Pedido inválido.");
  if (match[2] === "bookmark") {
    assert(lesson.topics.some(topic => topic.id === input.topicId), "Tópico inválido.");
    const resume = { lesson: number, topicId: input.topicId };
    await updateFollowing(following, course => {
      const matches = value => value.resume?.lesson === number && value.resume.topicId === input.topicId;
      if (matches(course)) return null;
      course.resume = resume;
      return matches;
    }, `Salvar retomada da aula ${number}`);
    return reply(200, resume);
  }
  const record = await storage.get(attemptPath(number), true);
  const previous = record?.data;
  const markStudied = attempt => updateFollowing(following, course => {
    const matches = value => (value.baseline?.studiedThrough ?? 0) >= number ||
      value.entries.some(item => item.lesson === number && item.progress);
    if (matches(course)) return null;
    course.entries.push({ id: attempt.id, lesson: number, title: lesson.title,
      date: date.format(new Date()), progress: "studied" });
    course.schedule ??= [];
    if (!course.schedule.some(item => item.lesson === number)) {
      course.schedule.push({ lesson: number, title: lesson.title });
    }
    return matches;
  }, `Registrar leitura da aula ${number}`);
  if (previous?.submittedAt && input.submit) {
    await markStudied(previous);
    return reply(200, { attempt: previous, version: record.sha });
  }
  assert((record?.sha ?? null) === input.version, "Há uma versão mais recente. Reabra a aula.", 409);
  const attempt = prepareAttempt(lesson, previous, input);
  const result = await storage.put(attemptPath(number), attempt, record?.sha,
    attempt.submittedAt ? `Entregar exercício da aula ${number}` : `Salvar rascunho da aula ${number}`);
  if (attempt.submittedAt) await markStudied(attempt);
  return reply(200, { attempt, version: result.content.sha });
}
