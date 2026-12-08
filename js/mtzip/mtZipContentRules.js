/** Step 5c — port of MT_Validation/session_content_rules.py */

import { PermissionContext } from '../shared/sessionCsv.js';
import { findallDesc, getAttr } from './mtZipDom.js';

const ICT_SUBJECTS_RULE40_EXEMPT = new Set([
  'تكنولوجيا المعلومات والاتصالات',
  'information and communication technology',
  'ict',
  'تكنولوجيا المعلومات والاتصالات (ict)',
  'information and communication technology (ict)',
]);

const WORKSHEET_COUNT_BOUNDS = {
  1: [20, 40],
  2: [15, 25],
  3: [10, 20],
  4: [10, 15],
};

const REGULAR_SECTION_MIN_EXAMPLE_SLIDES = 2;
const REGULAR_SECTION_MIN_INTERACTIVE_EXAMPLE_SLIDES = 2;
const RULE40_LIVE_ROLES = new Set(['example', 'interactive_example']);
const RULE40_WORKSHEET_ROLES = new Set(['practice']);
const QUESTION_ID_RE = /^\d{12}(?:\.\d+)?$/;

export function cellStr(value) {
  if (value == null) return '';
  return String(value).trim();
}

export function normalizeMetasessionType(value) {
  const text = cellStr(value);
  const lowered = text.toLowerCase();
  if (lowered === 'full curriculum') return 'regular';
  if (lowered === 'final revision') return 'revision';
  if (lowered === 'foundation') return 'foundation';
  return lowered;
}

export function normalizeSectionType(value) {
  return normalizeMetasessionType(value);
}

export function splitQuestionIdForApi(qId) {
  const s = cellStr(qId);
  if (!s) return [null, null];
  const dot = s.indexOf('.');
  if (dot < 0) return [s, null];
  const intPart = s.slice(0, dot).trim();
  const decPart = s.slice(dot + 1).trim();
  if (!intPart) return [null, null];
  if (!decPart || decPart === '0') return [intPart, null];
  const n = Number(decPart);
  if (Number.isNaN(n)) return [intPart, null];
  return [intPart, n];
}

export function isQuestionId(value) {
  const s = cellStr(value);
  return Boolean(s && QUESTION_ID_RE.test(s));
}

function questionTypeFromMetadata(qId, metadataById) {
  const [baseId, typeIndex] = splitQuestionIdForApi(qId);
  if (!baseId) return null;
  const metadata = metadataById[baseId];
  if (!metadata) return null;
  const types = metadata.type;
  if (typeof types === 'string') return cellStr(types).toLowerCase();
  if (!Array.isArray(types) || !types.length) return null;
  if (typeIndex == null) return cellStr(types[0]).toLowerCase();
  const idx = typeIndex - 1;
  if (idx >= 0 && idx < types.length) return cellStr(types[idx]).toLowerCase();
  return null;
}

function collectRegularSectionsFromXml(root) {
  const regular = {};
  for (const section of findallDesc(root, 'section')) {
    const sid = cellStr(getAttr(section, 'section_id'));
    const stype = normalizeSectionType(getAttr(section, 'section_type'));
    if (sid && stype === 'regular') regular[sid] = stype;
  }
  return regular;
}

function collectAllSectionsFromXml(root) {
  const sections = {};
  for (const section of findallDesc(root, 'section')) {
    const sid = cellStr(getAttr(section, 'section_id'));
    const stype = normalizeSectionType(getAttr(section, 'section_type'));
    if (sid) sections[sid] = stype || 'unknown';
  }
  return sections;
}

function validateTotalSectionCount(sections, xmlMetasessionType, permissions) {
  if (normalizeMetasessionType(xmlMetasessionType) !== 'regular') return [];
  const count = Object.keys(sections).length;
  if (count < 1) return [`Session must have between 1 and 4 sections; found ${count}.`];
  if (count > 4) {
    const perms = permissions || new PermissionContext();
    if (perms.hasSessionPermission('extra_regular_sections')) return [];
    return [`Session must have between 1 and 4 sections; found ${count}.`];
  }
  return [];
}

function countWorksheetQuestionsForSectionXml(section) {
  let count = 0;
  for (const child of section.children) {
    if (child.tagName === 'worksheet') count += findallDirectQuestions(child).length;
  }
  return count;
}

function findallDirectQuestions(el) {
  return [...el.children].filter((c) => c.tagName === 'question');
}

function validateRegularSectionWorksheetCountsXml(regularSections, root, permissions) {
  if (!Object.keys(regularSections).length) return [];
  const bounds = WORKSHEET_COUNT_BOUNDS[Object.keys(regularSections).length];
  if (!bounds) return [];
  const [minQ, maxQ] = bounds;
  const errors = [];
  const perms = permissions || new PermissionContext();
  for (const section of findallDesc(root, 'section')) {
    const sid = cellStr(getAttr(section, 'section_id'));
    if (!(sid in regularSections)) continue;
    if (
      perms.hasSectionPermission(sid, 'questionless_section')
      || perms.hasSectionPermission(sid, 'free_worksheet_question_count')
    ) continue;
    const count = countWorksheetQuestionsForSectionXml(section);
    if (count === 0) {
      errors.push(`section ${sid}: regular section must have a worksheet with questions.`);
    } else if (count < minQ || count > maxQ) {
      errors.push(
        `section ${sid}: worksheet has ${count} question(s); `
        + `expected ${minQ}-${maxQ} for ${Object.keys(regularSections).length} regular section(s).`,
      );
    }
  }
  return errors;
}

function validateRegularSectionLiveRolesXml(regularSections, root, permissions) {
  const errors = [];
  const perms = permissions || new PermissionContext();
  for (const section of findallDesc(root, 'section')) {
    const sid = cellStr(getAttr(section, 'section_id'));
    if (!(sid in regularSections)) continue;
    if (perms.hasSectionPermission(sid, 'questionless_section')) continue;
    let exampleCount = 0;
    let interactiveCount = 0;
    for (const slide of findallDesc(section, 'slide')) {
      if (getAttr(slide, 'slide_category') !== 'question') continue;
      const role = cellStr(getAttr(slide, 'slide_role')).toLowerCase().replace(/ /g, '_');
      if (role === 'example') exampleCount += 1;
      else if (role === 'interactive_example') interactiveCount += 1;
    }
    if (
      exampleCount < REGULAR_SECTION_MIN_EXAMPLE_SLIDES
      && !perms.hasSectionPermission(sid, 'no_examples')
    ) {
      errors.push(`section ${sid}: missing at least two example question slides.`);
    }
    if (
      interactiveCount < REGULAR_SECTION_MIN_INTERACTIVE_EXAMPLE_SLIDES
      && !perms.hasSectionPermission(sid, 'no_interactive_examples')
    ) {
      errors.push(`section ${sid}: missing at least two interactive_example question slides.`);
    }
  }
  return errors;
}

function validateSectionsHaveInstructionalFromXml(root) {
  const errors = [];
  for (const section of findallDesc(root, 'section')) {
    const sid = cellStr(getAttr(section, 'section_id')) || '<unknown>';
    let hasInstructional = false;
    for (const slide of findallDesc(section, 'slide')) {
      const role = cellStr(getAttr(slide, 'slide_role')).toLowerCase().replace(/ /g, '_');
      if (role === 'instructional') {
        hasInstructional = true;
        break;
      }
    }
    if (!hasInstructional) {
      errors.push(`section ${sid}: missing at least one instructional slide.`);
    }
  }
  return errors;
}

function normalizeGradeDigits(grade) {
  const match = cellStr(grade).match(/\d+/);
  if (match) return String(Number(match[0]));
  return cellStr(grade);
}

function isRule40Exempt(grade, subject) {
  let g = -1;
  try {
    g = parseInt(normalizeGradeDigits(grade), 10);
    if (Number.isNaN(g)) g = -1;
  } catch {
    g = -1;
  }
  if (g === 10 || g === 11 || g === 12) return true;
  const subj = cellStr(subject).toLowerCase();
  if (g === 1 && subj === 'اللغة العربية') return true;
  return ICT_SUBJECTS_RULE40_EXEMPT.has(subj);
}

function rule40BucketForRole(role) {
  let normalized = cellStr(role).toLowerCase().replace(/ /g, '_');
  if (normalized === 'interactive') normalized = 'interactive_example';
  if (RULE40_LIVE_ROLES.has(normalized)) return 'live';
  if (RULE40_WORKSHEET_ROLES.has(normalized)) return 'worksheet';
  return null;
}

function xmlQuestionRowsForRule40(root) {
  const rows = [];
  for (const slide of findallDesc(root, 'slide')) {
    if (getAttr(slide, 'slide_category') !== 'question') continue;
    const qid = cellStr(getAttr(slide, 'question_id'));
    if (!qid) continue;
    let role = cellStr(getAttr(slide, 'slide_role')).toLowerCase().replace(/ /g, '_');
    if (role === 'interactive') role = 'interactive_example';
    if (RULE40_LIVE_ROLES.has(role)) rows.push({ question_id: qid, question_role: role });
  }
  for (const question of findallDesc(root, 'question')) {
    if (question.parentElement?.tagName !== 'worksheet') continue;
    const qid = cellStr(getAttr(question, 'question_id'));
    if (qid) rows.push({ question_id: qid, question_role: 'practice' });
  }
  return rows;
}

function validateRule40_60Mcq(
  xmlMetasessionType,
  rows,
  metadataById,
  { grade = '', subject = '', permissions = null } = {},
) {
  if (normalizeMetasessionType(xmlMetasessionType) !== 'regular') return [];
  const perms = permissions || new PermissionContext();
  if (perms.hasSessionPermission('mcq_free_percentage')) return [];
  if (isRule40Exempt(grade, subject)) return [];

  let liveTotal = 0;
  let liveMcq = 0;
  let worksheetTotal = 0;
  let worksheetMcq = 0;
  for (const row of rows) {
    const qid = cellStr(row.question_id);
    if (!qid || !isQuestionId(qid)) continue;
    const bucket = rule40BucketForRole(row.question_role);
    if (!bucket) continue;
    const qType = questionTypeFromMetadata(qid, metadataById);
    if (!qType) continue;
    if (bucket === 'live') {
      liveTotal += 1;
      if (qType === 'mcq') liveMcq += 1;
    } else {
      worksheetTotal += 1;
      if (qType === 'mcq') worksheetMcq += 1;
    }
  }
  const errors = [];
  const total = liveTotal + worksheetTotal;
  const mcq = liveMcq + worksheetMcq;
  if (total > 0 && mcq / total > 0.6) {
    const pct = Math.round(1000 * mcq / total) / 10;
    const nonMcq = total - mcq;
    const nonPct = Math.round(1000 * nonMcq / total) / 10;
    errors.push(
      `MCQ share is ${pct}% (${mcq}/${total}); must be less than or equal to 60% `
      + `(non-MCQ must be at least 40%; currently ${nonPct}%).`,
    );
  }
  if (liveTotal > 0 && liveMcq === liveTotal) {
    errors.push(
      `Live question slides have 0% non-MCQ (${liveMcq}/${liveTotal} MCQ); `
      + 'at least one non-MCQ live question is required.',
    );
  }
  if (worksheetTotal > 0 && worksheetMcq === worksheetTotal) {
    errors.push(
      `Worksheet questions have 0% non-MCQ (${worksheetMcq}/${worksheetTotal} MCQ); `
      + 'at least one non-MCQ practice question is required.',
    );
  }
  return errors;
}

function validateQuestionIdUniquenessFromXml(root, permissions = null) {
  const perms = permissions || new PermissionContext();
  if (perms.hasSessionPermission('allow_duplicate_question_id')) return [];
  const locations = {};
  const add = (qid, label) => {
    if (qid && isQuestionId(qid)) {
      if (!locations[qid]) locations[qid] = [];
      locations[qid].push(label);
    }
  };
  for (const slide of findallDesc(root, 'slide')) {
    if (getAttr(slide, 'slide_category') !== 'question') continue;
    const qid = cellStr(getAttr(slide, 'question_id'));
    const sn = cellStr(getAttr(slide, 'slide_number')) || '?';
    add(qid, `live slide ${sn}`);
  }
  for (const question of findallDesc(root, 'question')) {
    if (question.parentElement?.tagName === 'worksheet') {
      add(cellStr(getAttr(question, 'question_id')), 'worksheet');
    } else if (question.parentElement?.tagName === 'exam') {
      add(cellStr(getAttr(question, 'question_id')), 'exam');
    }
  }
  const errors = [];
  for (const qid of Object.keys(locations).sort()) {
    const places = locations[qid];
    if (places.length > 1) {
      errors.push(`Duplicate question_id '${qid}' found at: ${places.join(', ')}.`);
    }
  }
  return errors;
}

export function validateSessionContentRulesFromXml(
  root,
  {
    xmlMetasessionType,
    metadataById = null,
    grade = '',
    subject = '',
    permissions = null,
  },
) {
  const regularSections = collectRegularSectionsFromXml(root);
  const allSections = collectAllSectionsFromXml(root);
  const errors = validateTotalSectionCount(allSections, xmlMetasessionType, permissions);
  errors.push(...validateQuestionIdUniquenessFromXml(root, permissions));
  errors.push(...validateRegularSectionWorksheetCountsXml(regularSections, root, permissions));
  errors.push(...validateRegularSectionLiveRolesXml(regularSections, root, permissions));
  errors.push(...validateSectionsHaveInstructionalFromXml(root));
  if (metadataById != null) {
    errors.push(...validateRule40_60Mcq(
      xmlMetasessionType,
      xmlQuestionRowsForRule40(root),
      metadataById,
      { grade, subject, permissions },
    ));
  }
  return errors;
}
