/** Steps 1–11b — port of MT_Validation/validate_mt.py XML rules. */

import {
  childrenOf,
  elemText,
  findallDesc,
  findallDirect,
  findChild,
  getAttr,
  pySetRepr,
} from './mtZipDom.js';

export const METASESSION_TYPE_ALIASES = {
  Foundation: 'foundation',
  foundation: 'foundation',
  'Full Curriculum': 'regular',
  'full curriculum': 'regular',
  regular: 'regular',
  'Final Revision': 'revision',
  'final revision': 'revision',
  revision: 'revision',
};

export const NORMALIZED_METASESSION_TYPES = new Set(['foundation', 'regular', 'revision']);
export const PRESENTATION_ROLES = new Set(['title', 'toc', 'instructional', 'video', 'activity', 'thank_you']);
export const QUESTION_ROLES = new Set(['example', 'interactive_example']);

const EXAMPLE_TITLES = {
  en: 'Example', ar: 'مثال', fr: 'Exemple', es: 'Ejemplo', de: 'Beispiel', it: 'Esempio',
};
const INTERACTIVE_EXAMPLE_TITLES = {
  en: 'Interactive Example',
  ar: 'مثال تفاعلي',
  fr: 'Exemple Interactif',
  es: 'Ejemplo Interactivo',
  de: 'Interaktives Beispiel',
  it: 'Esempio Interattivo',
};
const THANK_YOU_TITLES = {
  en: 'Thank You!',
  ar: 'شكرًا جزيلًا!',
  fr: 'Merci!',
  es: '¡Gracias!',
  de: 'Vielen Dank!',
  it: 'Grazie!',
};
const WELL_DONE_TITLES = {
  ar: 'عمل رائع!',
  de: 'Gut gemacht!',
  en: 'Well Done!',
  es: '¡Bien hecho!',
  fr: 'Bravo !',
  it: 'Ben fatto!',
};
const SUPPORTED_LANGUAGES = new Set(Object.keys(EXAMPLE_TITLES));
const EXCLUDED_SUBJECTS = new Set([
  'Mathematics • Arts Section',
  'Mathematics • Scientific Section',
  'الرياضيات • القسم الأدبي',
  'الرياضيات • القسم العلمي',
]);
const QUESTION_ID_RE = /^\d{12}\.\d{2}$/;
const PLAIN_ID_RE = /^\d{12}$/;
const QUESTION_CONTAINER_ID_ATTR = {
  worksheet: 'worksheet_id',
  essay_questions: 'essay_questions_id',
  exam: 'exam_id',
};
const TASHKEEL_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function toInt(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(String(value).trim());
  if (!Number.isInteger(n)) return null;
  return n;
}

export function normalizeMetasessionTypeXml(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (Object.prototype.hasOwnProperty.call(METASESSION_TYPE_ALIASES, text)) {
    return METASESSION_TYPE_ALIASES[text];
  }
  return text.toLowerCase();
}

export function normalizeSectionTypeXml(value) {
  if (value == null) return null;
  const text = String(value).trim();
  const lowered = text.toLowerCase();
  if (lowered === 'full curriculum') return 'regular';
  if (lowered === 'final revision') return 'revision';
  if (lowered === 'foundation') return 'foundation';
  return lowered;
}

export function parseQuestionId(questionId) {
  if (questionId && QUESTION_ID_RE.test(questionId)) {
    const [base, part] = questionId.split('.');
    return [base, Number(part)];
  }
  return [null, null];
}

export function areQuestionTypesCompatible(xmlType, apiType) {
  if (xmlType === apiType) return true;
  if (xmlType === 'frq' && ['frq', 'frq_ai', 'short_answer', 'essay'].includes(apiType)) return true;
  if (xmlType === 'gap' && ['gap', 'gapText'].includes(apiType)) return true;
  return false;
}

export function collectSlides(root) {
  const slides = [];
  const add = (elem, sectionId) => {
    slides.push({
      elem,
      section_id: sectionId,
      slide_id: getAttr(elem, 'slide_id'),
      slide_number: getAttr(elem, 'slide_number'),
      slide_number_int: toInt(getAttr(elem, 'slide_number')),
      slide_category: getAttr(elem, 'slide_category'),
      slide_role: getAttr(elem, 'slide_role'),
      slide_title: getAttr(elem, 'slide_title'),
      video_id: getAttr(elem, 'video_id'),
      question_id: getAttr(elem, 'question_id'),
      question_type: getAttr(elem, 'question_type'),
      number_of_parts: getAttr(elem, 'number_of_parts'),
      part_number: getAttr(elem, 'part_number'),
    });
  };
  for (const child of childrenOf(root)) {
    if (child.tagName === 'slide') add(child, null);
    else if (child.tagName === 'section') {
      const sectionId = getAttr(child, 'section_id');
      for (const sub of findallDesc(child, 'slide')) add(sub, sectionId);
    }
  }
  return slides;
}

export function collectAllQuestions(root, slides) {
  const questions = [];
  for (const s of slides) {
    if (QUESTION_ROLES.has(s.slide_role)) {
      const label = s.slide_id || s.slide_number || '<unknown>';
      questions.push({
        question_id: s.question_id,
        question_type: s.question_type,
        number_of_parts: s.number_of_parts,
        part_number: s.part_number,
        origin: 'live',
        source: `${s.slide_role} slide '${label}'`,
        section_id: s.section_id,
        slide_number_int: s.slide_number_int,
      });
    }
  }
  for (const q of findallDesc(root, 'question')) {
    const p = q.parentElement;
    const container = p ? p.tagName : '?';
    const idAttr = QUESTION_CONTAINER_ID_ATTR[container];
    const cid = (p && idAttr ? getAttr(p, idAttr) : null) || '<unknown>';
    let sectionId = null;
    let cur = p;
    while (cur) {
      if (cur.tagName === 'section') {
        sectionId = getAttr(cur, 'section_id');
        break;
      }
      cur = cur.parentElement;
    }
    questions.push({
      question_id: getAttr(q, 'question_id'),
      question_type: getAttr(q, 'question_type'),
      number_of_parts: getAttr(q, 'number_of_parts'),
      part_number: getAttr(q, 'part_number'),
      origin: container,
      source: `${container} '${cid}'`,
      section_id: sectionId,
      slide_number_int: null,
    });
  }
  return questions;
}

function expectedSeason(gradeInt, term, courseType) {
  const label = String(courseType || '').trim().toLowerCase();
  const termS = String(term || '').trim();
  if (gradeInt >= 1 && gradeInt <= 10) {
    if (label === 'foundation') return '1';
    if (termS === '0') return '1';
    if (termS === '1' && label === 'full curriculum') return '2';
    if (termS === '1' && label === 'final revision') return '3';
    if (termS === '2' && label === 'full curriculum') return '4';
    if (termS === '2' && label === 'final revision') return '5';
  }
  if ((gradeInt === 11 || gradeInt === 12) && termS === '0') {
    if (label === 'foundation') return '6';
    if (label === 'full curriculum') return '7';
    if (label === 'final revision') return '8';
  }
  return null;
}

function courseTypeFromApiData(apiData) {
  if (!apiData) return '';
  let raw = apiData.course_type;
  if (raw == null || String(raw).trim() === '') raw = apiData.metasession_type;
  return String(raw || '').trim();
}

export function validateSeasonFromCourseType(metadata, apiData) {
  const errors = [];
  if (!apiData) {
    errors.push('metasession: cannot validate season — Metasession API data unavailable.');
    return errors;
  }
  const courseType = courseTypeFromApiData(apiData);
  if (!courseType) {
    errors.push('metasession: cannot validate season — Metasession API did not return course_type.');
    return errors;
  }
  const grade = metadata.grade;
  const term = metadata.term;
  const season = metadata.season;
  let gradeInt;
  try {
    gradeInt = parseInt(String(grade).trim(), 10);
    if (Number.isNaN(gradeInt)) return errors;
  } catch {
    return errors;
  }
  const exp = expectedSeason(gradeInt, term, courseType);
  if (exp == null) {
    errors.push(
      `metasession: cannot determine expected season for course_type `
      + `'${courseType}', grade ${gradeInt}, term '${term}'`,
    );
  } else if (String(season) !== exp) {
    errors.push(
      `metasession: 'season' should be '${exp}' for course_type '${courseType}' `
      + `grade ${gradeInt} term '${term}' (got '${season}')`,
    );
  }
  return errors;
}

export function validateMetasession(root) {
  const errors = [];
  const metasessionId = getAttr(root, 'metasession_id');
  const metasessionNumber = getAttr(root, 'metasession_number');
  const language = getAttr(root, 'language');
  const country = getAttr(root, 'country');
  const grade = getAttr(root, 'grade');
  const subject = getAttr(root, 'subject');
  const metasessionType = getAttr(root, 'metasession_type');
  const season = getAttr(root, 'season');
  const term = getAttr(root, 'term');

  if (!language) errors.push("metasession: missing/empty 'language'");
  if (!country) errors.push("metasession: missing/empty 'country'");
  if (!subject) errors.push("metasession: missing/empty 'subject'");

  if (!grade) {
    errors.push("metasession: missing/empty 'grade'");
  } else if (!/^\d+$/.test(grade) || String(Number(grade)) !== grade || Number(grade) < 1 || Number(grade) > 12) {
    errors.push(
      `metasession: 'grade' must be an integer 1-12 without prefix/leading zero `
      + `(got '${grade}')`,
    );
  }

  const normalizedType = normalizeMetasessionTypeXml(metasessionType);
  if (!NORMALIZED_METASESSION_TYPES.has(normalizedType)) {
    const sorted = [...NORMALIZED_METASESSION_TYPES].sort();
    errors.push(
      `metasession: 'metasession_type' must be one of `
      + `[${sorted.map((t) => `'${t}'`).join(', ')}] or a supported legacy label `
      + `(got '${metasessionType}')`,
    );
  }

  const meta = {
    metasession_id: metasessionId,
    metasession_number: metasessionNumber,
    language,
    country,
    grade,
    subject,
    metasession_type: normalizedType,
    metasession_type_raw: metasessionType,
    season,
    term,
  };
  return [errors, meta];
}

export function validateMetasessionTitle(root) {
  const title = findChild(root, 'metasession_title');
  if (!title) return ['<metasession_title> element is missing'];
  const text = elemText(title);
  if (!text || !text.trim()) return ['<metasession_title> must not be empty'];
  return [];
}

export function validateSlidesGeneral(slides) {
  const errors = [];
  const required = ['slide_id', 'slide_number', 'slide_category', 'slide_role', 'slide_title'];
  for (const s of slides) {
    const label = s.slide_id || s.slide_number || '<unknown>';
    for (const attr of required) {
      const value = s[attr];
      if (value == null || String(value).trim() === '') {
        errors.push(`Slide '${label}': missing/empty '${attr}'`);
      }
    }
    const category = s.slide_category;
    const role = s.slide_role;
    if (category === 'presentation') {
      if (role != null && !PRESENTATION_ROLES.has(role)) {
        errors.push(
          `Slide '${label}': role '${role}' invalid for slide_category='presentation'`,
        );
      }
    } else if (category === 'question') {
      if (role != null && !QUESTION_ROLES.has(role)) {
        errors.push(
          `Slide '${label}': role '${role}' invalid for slide_category='question'`,
        );
      }
    } else if (category != null) {
      errors.push(
        `Slide '${label}': invalid slide_category '${category}' `
        + `(expected 'presentation' or 'question')`,
      );
    }
  }
  return errors;
}

export function validateSlideNumberSequence(root) {
  const errors = [];
  const slides = findallDesc(root, 'slide');
  const n = slides.length;
  for (let i = 0; i < slides.length; i += 1) {
    const expected = i + 1;
    const slide = slides[i];
    const actual = getAttr(slide, 'slide_number');
    const expectedS = String(expected);
    if (actual !== expectedS) {
      const label = getAttr(slide, 'slide_id') || actual || '<unknown>';
      errors.push(
        `slide_number sequence invalid: expected 1..${n} in document order `
        + `(first mismatch: slide '${label}' should be '${expectedS}', `
        + `got '${actual}')`,
      );
      break;
    }
  }
  if (n >= 1) {
    const role1 = (getAttr(slides[0], 'slide_role') || '').trim();
    if (role1 !== 'title') {
      errors.push(`Slide 1 must have slide_role 'title' (got '${role1}')`);
    }
  }
  if (n >= 2) {
    const role2 = (getAttr(slides[1], 'slide_role') || '').trim();
    if (role2 !== 'toc') {
      errors.push(`Slide 2 must have slide_role 'toc' (got '${role2}')`);
    }
  }
  return errors;
}

export function validateSlideGroups(root) {
  const errors = [];
  const seenGroupIds = {};
  for (const group of findallDesc(root, 'slide_group')) {
    const groupId = getAttr(group, 'slide_group_id');
    const label = groupId || '<unknown>';
    if (!groupId) {
      errors.push("slide_group: missing/empty 'slide_group_id'");
    } else if (!PLAIN_ID_RE.test(groupId)) {
      errors.push(`slide_group '${label}': slide_group_id must be a 12-digit ID`);
    } else {
      seenGroupIds[groupId] = (seenGroupIds[groupId] || 0) + 1;
    }
    const pages = getAttr(group, 'pages');
    if (pages !== 'single' && pages !== 'multiple') {
      errors.push(
        `slide_group '${label}': pages must be 'single' or 'multiple' (got '${pages}')`,
      );
    }
    const children = childrenOf(group);
    if (!children.length) {
      errors.push(`slide_group '${label}': must contain at least one child slide`);
    }
    for (const child of children) {
      if (child.tagName === 'slide_group') {
        errors.push(`slide_group '${label}': nested slide_group is not allowed`);
      } else if (child.tagName !== 'slide') {
        errors.push(
          `slide_group '${label}': child <${child.tagName}> is invalid; expected <slide>`,
        );
      }
    }
  }
  for (const [groupId, count] of Object.entries(seenGroupIds)) {
    if (count > 1) errors.push(`Duplicate slide_group_id '${groupId}' used ${count} times`);
  }
  return errors;
}

export function validateSections(root, metasessionType, permissions = null) {
  const errors = [];
  const sections = findallDirect(root, 'section');
  const normalizedType = normalizeMetasessionTypeXml(metasessionType);
  for (const section of sections) {
    const sectionId = getAttr(section, 'section_id');
    const label = sectionId || '<unknown>';
    if (!sectionId) errors.push("Section: missing/empty 'section_id'");
    const sectionType = getAttr(section, 'section_type');
    if (!sectionType) {
      errors.push(`Section '${label}': missing/empty 'section_type'`);
    } else {
      const sectionTypeNormalized = normalizeSectionTypeXml(sectionType);
      if (normalizedType === 'foundation' && sectionTypeNormalized !== 'foundation') {
        errors.push(
          `Section '${label}': section_type must be 'foundation' for a `
          + `foundation metasession (got '${sectionType}')`,
        );
      } else if (normalizedType === 'regular' && !['regular', 'revision'].includes(sectionTypeNormalized)) {
        errors.push(
          `Section '${label}': section_type must be 'regular' or 'revision' `
          + `for a regular metasession (got '${sectionType}')`,
        );
      } else if (normalizedType === 'revision' && sectionTypeNormalized !== 'revision') {
        errors.push(
          `Section '${label}': section_type must be 'revision' for a `
          + `revision metasession (got '${sectionType}')`,
        );
      }
    }
    const title = findChild(section, 'section_title');
    const titleText = elemText(title);
    if (!title || !titleText || !titleText.trim()) {
      errors.push(`Section '${label}': missing/empty <section_title>`);
    }
    if (!findChild(section, 'worksheet')) {
      const stypeForWs = sectionType ? normalizeSectionTypeXml(sectionType) : null;
      if (!['revision', 'foundation'].includes(stypeForWs)) {
        const skipWs = permissions != null && permissions.hasSectionPermission(sectionId, 'questionless_section');
        if (!skipWs) errors.push(`Section '${label}': missing <worksheet>`);
      }
    }
  }
  for (const tag of ['worksheet', 'essay_questions']) {
    for (const elem of findallDesc(root, tag)) {
      const parent = elem.parentElement;
      if (!parent || parent.tagName !== 'section') {
        errors.push(
          `<${tag}> must be a direct child of <section> only `
          + `(found under <${parent ? parent.tagName : '?'}>)`,
        );
      }
    }
  }
  return errors;
}

export function validateSectionSlides(slides, language) {
  const errors = [];
  for (const s of slides) {
    if (s.section_id == null) continue;
    const role = s.slide_role;
    const label = s.slide_id || s.slide_number || '<unknown>';
    if (role === 'video') {
      if (!s.video_id) errors.push(`Video slide '${label}': missing 'video_id'`);
      else if (s.video_id !== s.slide_id) {
        errors.push(
          `Video slide '${label}': video_id '${s.video_id}' must equal `
          + `slide_id '${s.slide_id}'`,
        );
      }
    } else if (QUESTION_ROLES.has(role)) {
      for (const attr of ['question_id', 'question_type', 'number_of_parts', 'part_number']) {
        if (s[attr] == null || String(s[attr]).trim() === '') {
          errors.push(`${role} slide '${label}': missing/empty '${attr}'`);
        }
      }
      if (s.question_id && s.slide_id && s.question_id !== s.slide_id) {
        errors.push(
          `${role} slide '${label}': slide_id must equal question_id `
          + `(question_id='${s.question_id}')`,
        );
      }
      if (SUPPORTED_LANGUAGES.has(language)) {
        const expected = role === 'example' ? EXAMPLE_TITLES[language] : INTERACTIVE_EXAMPLE_TITLES[language];
        if (s.slide_title !== expected) {
          errors.push(
            `${role} slide '${label}': slide_title should be '${expected}' `
            + `for language '${language}' (got '${s.slide_title}')`,
          );
        }
      }
    }
  }
  return errors;
}

function validateQuestionAttrs(question, context) {
  const errors = [];
  const qid = getAttr(question, 'question_id') || '<unknown>';
  for (const attr of ['question_id', 'question_type', 'number_of_parts', 'part_number']) {
    const value = getAttr(question, attr);
    if (value == null || String(value).trim() === '') {
      errors.push(`${context}: question '${qid}' missing/empty '${attr}'`);
    }
  }
  return errors;
}

export function validateWorksheets(root) {
  const errors = [];
  for (const worksheet of findallDesc(root, 'worksheet')) {
    const wsId = getAttr(worksheet, 'worksheet_id');
    const label = wsId || '<unknown>';
    if (!wsId) errors.push("Worksheet: missing/empty 'worksheet_id'");
    for (const question of findallDirect(worksheet, 'question')) {
      errors.push(...validateQuestionAttrs(question, `Worksheet '${label}'`));
    }
  }
  return errors;
}

export function validateEssayQuestions(root) {
  const errors = [];
  for (const essay of findallDesc(root, 'essay_questions')) {
    const eqId = getAttr(essay, 'essay_questions_id');
    const label = eqId || '<unknown>';
    if (!eqId) errors.push("Essay questions: missing/empty 'essay_questions_id'");
    for (const question of findallDirect(essay, 'question')) {
      errors.push(...validateQuestionAttrs(question, `Essay questions '${label}'`));
      const qtype = getAttr(question, 'question_type');
      const qid = getAttr(question, 'question_id') || '<unknown>';
      if (qtype != null && qtype !== 'frq') {
        errors.push(
          `Essay questions '${label}': question '${qid}' must have `
          + `question_type='frq' (got '${qtype}')`,
        );
      }
    }
  }
  return errors;
}

export function validateThankYou(slides, language) {
  const errors = [];
  const thankYouSlides = slides.filter((s) => s.slide_role === 'thank_you');
  if (!thankYouSlides.length) return ['Thank-you slide is missing'];
  for (const s of thankYouSlides) {
    const label = s.slide_id || s.slide_number || '<unknown>';
    if (s.slide_category !== 'presentation') {
      errors.push(
        `Thank-you slide '${label}': slide_category must be 'presentation' `
        + `(got '${s.slide_category}')`,
      );
    }
    if (language in THANK_YOU_TITLES) {
      const expected = THANK_YOU_TITLES[language];
      if (s.slide_title !== expected) {
        errors.push(
          `Thank-you slide '${label}': slide_title should be '${expected}' `
          + `for language '${language}' (got '${s.slide_title}')`,
        );
      }
    }
  }
  return errors;
}

function normalizeWellDoneTitleForMatch(title) {
  let text = (title || '').trim().replace(TASHKEEL_RE, '').toLowerCase().trim();
  text = text.replace(/¡/g, '');
  text = text.replace(/^[!؟?。．. ]+|[!؟?。．. ]+$/g, '');
  text = text.replace(/\s+/g, ' ');
  return text;
}

const WELL_DONE_NORMALIZED = new Set(
  Object.values(WELL_DONE_TITLES).map(normalizeWellDoneTitleForMatch),
);

function isWellDoneTitle(title) {
  return WELL_DONE_NORMALIZED.has(normalizeWellDoneTitleForMatch(title));
}

export function validateWellDone(slides, language) {
  const errors = [];
  const wellDoneSlides = slides.filter((s) => isWellDoneTitle(s.slide_title || ''));
  if (!wellDoneSlides.length) return errors;
  if (!(language in WELL_DONE_TITLES)) return errors;
  const expected = WELL_DONE_TITLES[language];
  for (const s of wellDoneSlides) {
    const label = s.slide_id || s.slide_number || '<unknown>';
    if (s.slide_title !== expected) {
      errors.push(
        `Well-done slide '${label}': slide_title should be '${expected}' `
        + `for language '${language}' (got '${s.slide_title}')`,
      );
    }
  }
  return errors;
}

export function validateExam(root) {
  const errors = [];
  for (const exam of findallDirect(root, 'exam')) {
    const label = getAttr(exam, 'exam_id') || '<unknown>';
    const examId = getAttr(exam, 'exam_id');
    if (!examId) errors.push("Exam: missing/empty 'exam_id'");
    else if (!PLAIN_ID_RE.test(examId)) {
      errors.push(`Exam '${label}': exam_id must be a 12-digit ID`);
    }
    const titleAttr = getAttr(exam, 'exam_title');
    const titleChild = findChild(exam, 'exam_title');
    const titleChildText = elemText(titleChild);
    const titleOk = Boolean(titleAttr && titleAttr.trim())
      || Boolean(titleChild && titleChildText && titleChildText.trim());
    if (!titleOk) errors.push(`Exam '${label}': missing/empty 'exam_title'`);
    const duration = getAttr(exam, 'duration');
    if (!(duration && duration.trim())) {
      errors.push(`Exam '${label}': missing/empty 'duration'`);
    }
    for (const question of findallDirect(exam, 'question')) {
      errors.push(...validateQuestionAttrs(question, `Exam '${label}'`));
    }
  }
  return errors;
}

export function validateQuestionIds(slides) {
  const errors = [];
  const seen = {};
  for (const s of slides) {
    const sid = s.slide_id;
    if (sid) seen[sid] = (seen[sid] || 0) + 1;
  }
  for (const [sid, count] of Object.entries(seen)) {
    if (count > 1) errors.push(`Duplicate slide_id '${sid}' used ${count} times`);
  }
  const questionSlides = slides.filter((s) => QUESTION_ROLES.has(s.slide_role));
  const baseGroups = {};
  for (const s of questionSlides) {
    const qid = s.question_id;
    const label = s.slide_id || s.slide_number || '<unknown>';
    const [base, part] = parseQuestionId(qid);
    if (base == null) {
      errors.push(
        `Question slide '${label}': question_id '${qid}' has invalid format `
        + '(expected 12-digit base + .NN part)',
      );
      continue;
    }
    const nParts = toInt(s.number_of_parts);
    const partAttr = toInt(s.part_number);
    if (nParts == null) errors.push(`Question '${qid}': 'number_of_parts' must be numeric`);
    if (partAttr == null) errors.push(`Question '${qid}': 'part_number' must be numeric`);
    if (partAttr != null && partAttr !== part) {
      errors.push(
        `Question '${qid}': id part '${String(part).padStart(2, '0')}' does not match `
        + `part_number '${partAttr}'`,
      );
    }
    if (nParts === 1 && partAttr !== null && partAttr !== 1) {
      errors.push(`Question '${qid}': single-part question must have part_number='1'`);
    }
    if (!baseGroups[base]) baseGroups[base] = [];
    baseGroups[base].push({
      question_id: qid,
      part,
      n_parts: nParts,
      slide_number: s.slide_number_int,
      section_id: s.section_id,
    });
  }
  for (const [base, parts] of Object.entries(baseGroups)) {
    const declared = new Set(parts.map((p) => p.n_parts).filter((v) => v != null));
    const maxDeclared = declared.size ? Math.max(...declared) : 1;
    if (maxDeclared <= 1 && parts.length <= 1) continue;
    const partsSorted = [...parts].sort((a, b) => a.part - b.part);
    const presentParts = partsSorted.map((p) => p.part);
    if (declared.size > 1) {
      errors.push(
        `Multi-part question ${base}: inconsistent number_of_parts `
        + `across parts [${[...declared].sort((a, b) => a - b).join(', ')}]`,
      );
    }
    const expectedParts = [];
    for (let i = 1; i <= maxDeclared; i += 1) expectedParts.push(i);
    if (presentParts.join(',') !== expectedParts.join(',')) {
      errors.push(
        `Multi-part question ${base}: parts present [${presentParts.join(', ')}] do not `
        + `form a consecutive sequence [${expectedParts.join(', ')}] matching number_of_parts`,
      );
    }
    const slideNumbers = partsSorted.map((p) => p.slide_number);
    if (slideNumbers.every((n) => n != null)) {
      for (let i = 1; i < slideNumbers.length; i += 1) {
        if (slideNumbers[i] !== slideNumbers[i - 1] + 1) {
          errors.push(
            `Multi-part question ${base}: parts not in consecutive slides `
            + `(slide ${slideNumbers[i - 1]} then ${slideNumbers[i]})`,
          );
          break;
        }
      }
    }
    const sectionIds = new Set(partsSorted.map((p) => p.section_id));
    if (sectionIds.size > 1) {
      errors.push(
        `Multi-part question ${base}: parts span multiple sections ${pySetRepr(sectionIds)}`,
      );
    }
  }
  return errors;
}

export function validateNonliveQuestionFormats(questions) {
  const errors = [];
  for (const entry of questions) {
    if (entry.origin === 'live') continue;
    const qid = entry.question_id;
    const src = entry.source;
    if (!qid) continue;
    const [base, part] = parseQuestionId(qid);
    if (base == null) {
      errors.push(
        `${src}: question_id '${qid}' has invalid format `
        + '(expected 12-digit base + .NN part)',
      );
      continue;
    }
    const nParts = toInt(entry.number_of_parts);
    const partAttr = toInt(entry.part_number);
    if (partAttr != null && partAttr !== part) {
      errors.push(
        `${src}: question '${qid}' id part '${String(part).padStart(2, '0')}' does not match `
        + `part_number '${partAttr}'`,
      );
    }
    if (nParts === 1 && partAttr !== null && partAttr !== 1) {
      errors.push(`${src}: question '${qid}' single-part must have part_number='1'`);
    }
  }
  return errors;
}

export async function validateQuestionsWithApi(questions, metadata, fetchQuestion) {
  const errors = [];
  const completeOrigins = new Set(['live', 'worksheet', 'exam']);
  const baseToEntries = new Map();
  for (const entry of questions) {
    const [base, part] = parseQuestionId(entry.question_id);
    if (base == null) continue;
    if (!baseToEntries.has(base)) baseToEntries.set(base, []);
    baseToEntries.get(base).push([entry, part]);
  }
  for (const [base, entries] of baseToEntries.entries()) {
    const [status, payload] = await fetchQuestion(base);
    if (status === 'notfound') {
      const sources = [...new Set(entries.map(([e]) => e.source))].sort();
      errors.push(
        `Question ${base}: does not exist (API returned 404) [${sources.join('; ')}]`,
      );
      continue;
    }
    if (status !== 'ok') {
      errors.push(`Question ${base}: API request failed (${payload})`);
      continue;
    }
    const apiData = payload;
    for (const field of ['language', 'country', 'grade', 'subject']) {
      const xmlValue = metadata[field];
      const apiValue = apiData[field];
      if (xmlValue !== apiValue) {
        if (field === 'subject' && (EXCLUDED_SUBJECTS.has(xmlValue) || EXCLUDED_SUBJECTS.has(apiValue))) {
          continue;
        }
        const sources = [...new Set(entries.map(([e]) => e.source))].sort();
        errors.push(
          `Question ${base}: ${field} mismatch - XML '${xmlValue}', `
          + `API '${apiValue}' [${sources.join('; ')}]`,
        );
      }
    }
    const apiTypes = apiData.type || [];
    const apiNParts = apiData.number_of_parts;
    for (const [entry, part] of entries) {
      const qid = entry.question_id;
      const qtype = entry.question_type;
      const src = entry.source;
      const origin = entry.origin;
      if (!(part >= 1 && part <= apiTypes.length)) {
        errors.push(
          `Question ${qid} (${src}): part ${part} requested but API has `
          + `${apiTypes.length} part(s)`,
        );
        continue;
      }
      const apiType = apiTypes[part - 1];
      if (!areQuestionTypesCompatible(qtype, apiType)) {
        errors.push(
          `Question ${qid} (${src}): type mismatch - XML '${qtype}', `
          + `API '${apiType}'`,
        );
      }
      if (completeOrigins.has(origin) && Number.isInteger(apiNParts)) {
        const xmlN = toInt(entry.number_of_parts);
        if (xmlN != null && xmlN !== apiNParts) {
          errors.push(
            `Question ${qid} (${src}): number_of_parts mismatch - `
            + `XML '${xmlN}', API '${apiNParts}'`,
          );
        }
      }
    }
    if (Number.isInteger(apiNParts) && apiNParts > 1) {
      for (const origin of [...completeOrigins].sort()) {
        const originParts = new Set(
          entries.filter(([e]) => e.origin === origin).map(([, p]) => p),
        );
        if (!originParts.size) continue;
        const missing = [];
        for (let m = 1; m <= apiNParts; m += 1) {
          if (!originParts.has(m)) missing.push(m);
        }
        if (missing.length) {
          const missingIds = missing.map((m) => `${base}.${String(m).padStart(2, '0')}`).join(', ');
          errors.push(
            `Multi-part question ${base}: missing parts vs API: `
            + `${missingIds} [${origin}]`,
          );
        }
      }
    }
  }
  return errors;
}

export { EXCLUDED_SUBJECTS };
