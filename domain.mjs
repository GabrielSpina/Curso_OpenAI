export function assert(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

export const student = "gabriel";
export const courseId = "ai-learning-path";
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
export const lessonPath = number => `lessons/${number}.json`;
export const attemptPath = number => `attempts/${student}/${number}.json`;
const evaluationPath = number => `evaluations/${student}/${number}.json`;

export function courseOf(data) {
  const course = data.profiles.find(profile => profile.id === student)
    ?.courses.find(item => item.id === courseId);
  assert(course, "Trilha ausente no Following.", 502);
  return course;
}

export function validateLesson(lesson, number) {
  const ids = items => Array.isArray(items) && items.every(item => item && typeof item.id === "string" &&
    /^[a-z0-9-]+$/.test(item.id)) && new Set(items.map(item => item.id)).size === items.length;
  assert(lesson.schema === 1 && lesson.number === number &&
    typeof lesson.moduleId === "string" && typeof lesson.lessonId === "string" &&
    Number.isInteger(lesson.revision) && lesson.revision >= 1 && typeof lesson.title === "string" &&
    ids(lesson.topics) && lesson.topics.length > 0 &&
    lesson.topics.every(topic => typeof topic.title === "string" && Array.isArray(topic.blocks)) &&
    ids(lesson.exercises) && lesson.exercises.length > 0 &&
    lesson.exercises.every(ex => typeof ex.prompt === "string" &&
      (ex.type === "text" || (["single", "multiple"].includes(ex.type) && ids(ex.options) &&
        ex.options.length > 1 && ex.options.every(option => typeof option.label === "string")))),
    "Formato da aula inválido.", 422);
  return lesson;
}

const blockKeys = {
  text: ["text"], code: ["text", "language"], diagram: ["text"], table: ["headers", "rows"],
  image: ["src", "alt"], reveal: ["label", "text"]
};

export function visibleLesson(lesson) {
  return {
    schema: lesson.schema, number: lesson.number, lessonId: lesson.lessonId, moduleId: lesson.moduleId,
    revision: lesson.revision, title: lesson.title, minutes: lesson.minutes,
    topics: lesson.topics.map(({ id, title, blocks }) => ({ id, title, blocks: blocks
      .filter(block => Object.hasOwn(blockKeys, block.type))
      .map(block => ({ type: block.type, ...Object.fromEntries(blockKeys[block.type]
        .map(key => [key, block[key]])) })) })),
    exercises: lesson.exercises.map(({ id, type, prompt, options }) => ({
      id, type, prompt, options: options?.map(({ id, label }) => ({ id, label }))
    }))
  };
}

export function prepareAttempt(lesson, previous, input, now = new Date()) {
  assert(!previous?.submittedAt, "Esta tentativa já foi entregue.", 409);
  assert(input.revision === lesson.revision && (!previous || previous.revision === lesson.revision),
    "A revisão da aula mudou. Preserve a versão original da tentativa.", 409);
  assert(input.answers && typeof input.answers === "object" && !Array.isArray(input.answers) &&
    Array.isArray(input.visited) && input.visited.every(id => lesson.topics.some(topic => topic.id === id)),
    "Respostas ou tópicos inválidos.");
  const answers = {};
  for (const exercise of lesson.exercises) {
    const value = Object.hasOwn(input.answers, exercise.id) ? input.answers[exercise.id] : undefined;
    if (value === undefined) { assert(!input.submit, "Responda a todos os exercícios."); continue; }
    const option = id => exercise.options?.some(item => item.id === id);
    assert(exercise.type === "text" ? typeof value === "string" && value.length <= 12000 &&
      (!input.submit || value.trim().length > 0) : exercise.type === "single" ? option(value) :
      Array.isArray(value) && (!input.submit || value.length > 0) && value.every(option) &&
      new Set(value).size === value.length, "Resposta inválida.");
    Object.defineProperty(answers, exercise.id, { value, enumerable: true });
  }
  return {
    schema: 1, id: previous?.id ?? `ai-${lesson.number}-${crypto.randomUUID()}`, student, courseId,
    lesson: lesson.number, lessonId: lesson.lessonId, revision: lesson.revision,
    answers, visited: [...new Set(input.visited)], updatedAt: now.toISOString(),
    ...(input.submit ? { submittedAt: now.toISOString() } : {})
  };
}

export async function updateFollowing(following, change, message) {
  await following.get("AGENTS.md");
  for (let retry = 0; retry < 4; retry++) {
    const { data, sha } = await following.get("estudos.json");
    const confirm = change(courseOf(data));
    if (!confirm) return;
    try {
      await following.put("estudos.json", data, sha, message);
    } catch (error) {
      if ((error.status === 409 || error.status === 422) && retry < 3) continue;
      throw error;
    }
    assert(confirm(courseOf((await following.get("estudos.json")).data)),
      "Alteração do Following ainda pendente de confirmação.", 502);
    return;
  }
}

export async function syncEvaluation(storage, following, number) {
  const evaluation = (await storage.get(evaluationPath(number), true))?.data;
  if (!evaluation) return null;
  const attempt = (await storage.get(attemptPath(number), true))?.data;
  const { grade } = evaluation;
  assert(attempt?.submittedAt && evaluation.schema === 1 && evaluation.attemptId === attempt.id &&
    evaluation.lesson === number && evaluation.revision === attempt.revision &&
    Number.isFinite(grade?.earned) && grade.earned >= 0 && Number.isFinite(grade?.possible) &&
    grade.possible > 0 && grade.earned <= grade.possible && typeof evaluation.feedback === "string",
    "Avaliação incompatível com a entrega.", 422);
  const lesson = validateLesson((await storage.get(lessonPath(number))).data, number);
  const entry = { id: attempt.id, lesson: number, title: lesson.title, date: day.format(new Date()),
    grade, progress: "complete" };
  await updateFollowing(following, course => {
    const matches = value => value.entries.some(item => item.id === entry.id && item.lesson === number &&
      item.progress === "complete" && item.grade?.earned === grade.earned && item.grade.possible === grade.possible);
    if (matches(course)) return null;
    const index = course.entries.findIndex(item => item.id === attempt.id);
    if (index === -1) course.entries.push(entry);
    else course.entries[index] = { ...course.entries[index], ...entry, date: course.entries[index].date };
    if (course.next?.lesson === number && number < course.total) {
      course.next = { lesson: number + 1, text: `Próxima aula · Aula ${number + 1}.` };
    }
    return matches;
  }, `Registrar avaliação da aula ${number}`);
  return { grade, feedback: evaluation.feedback };
}
