/** Step 5b — port of MT_Validation/section_validation.py */

import { fetchSectionDataCached, fetchMetasessionDataCached } from './mtZipApis.js';
import { cellStr, normalizeSectionType } from './mtZipContentRules.js';
import { childrenOf, findChild, getAttr, elemText, pyRepr } from './mtZipDom.js';

const QUESTION_ROLES = new Set(['example', 'interactive_example']);
const QUESTION_ID_RE = /^(\d{12})\.(\d{2})$/;
const SECTION_ID_RE = /^\d{12}$/;

function isSectionId(value) {
  return SECTION_ID_RE.test(cellStr(value));
}

function baseQuestionId(questionId) {
  const qid = cellStr(questionId);
  if (!qid) return null;
  const match = qid.match(QUESTION_ID_RE);
  if (match) return match[1];
  if (SECTION_ID_RE.test(qid)) return qid;
  return null;
}

function skipSectionQuestionValidation(sectionType) {
  return ['revision', 'foundation'].includes(normalizeSectionType(sectionType));
}

function pyListRepr(values) {
  return `[${values.map((v) => (typeof v === 'number' ? String(v) : pyRepr(v))).join(', ')}]`;
}

function collectSectionsFromXml(root, slides) {
  const sections = [];
  for (const child of childrenOf(root)) {
    if (child.tagName !== 'section') continue;
    const sectionId = cellStr(getAttr(child, 'section_id'));
    const sectionType = normalizeSectionType(getAttr(child, 'section_type'));
    const titleEl = findChild(child, 'section_title');
    const sectionTitle = titleEl ? (elemText(titleEl) || '').trim() : '';
    const usedIds = [];
    for (const slide of slides) {
      if (slide.section_id !== sectionId) continue;
      if (!QUESTION_ROLES.has(slide.slide_role)) continue;
      const base = baseQuestionId(slide.question_id);
      if (base) usedIds.push(base);
    }
    for (const worksheet of [...child.children].filter((c) => c.tagName === 'worksheet')) {
      for (const question of [...worksheet.children].filter((c) => c.tagName === 'question')) {
        const base = baseQuestionId(getAttr(question, 'question_id'));
        if (base) usedIds.push(base);
      }
    }
    sections.push({
      section_id: sectionId,
      section_type: sectionType,
      section_title: sectionTitle,
      used_question_ids: usedIds,
    });
  }
  return sections;
}

function validateXmlSectionCoverage(root, slides) {
  const errors = [];
  const sectionIds = new Set(
    collectSectionsFromXml(root, slides)
      .map((sec) => cellStr(sec.section_id))
      .filter(isSectionId),
  );
  if (!sectionIds.size) {
    errors.push('Session has no sections: XML contains no valid section_id values.');
  }
  const orphanExamples = [];
  for (const slide of slides) {
    if (!QUESTION_ROLES.has(slide.slide_role)) continue;
    const qid = cellStr(slide.question_id);
    if (!qid) continue;
    const sid = cellStr(slide.section_id);
    const label = slide.slide_number || slide.slide_id || '?';
    if (!isSectionId(sid)) {
      orphanExamples.push(
        `Slide ${label}: question_id '${qid}' is not assigned to a section `
        + '(missing section_id).',
      );
    }
  }
  if (orphanExamples.length) {
    const count = orphanExamples.length;
    const noun = count === 1 ? 'question' : 'questions';
    errors.push(`${count} ${noun} are not assigned to a section.`);
    errors.push(`Example: ${orphanExamples[0]}`);
  }
  return errors;
}

async function validateSectionTitlesFromXml(sections, fetchFn) {
  const errors = [];
  for (const section of sections) {
    const sid = section.section_id;
    if (!isSectionId(sid)) continue;
    const apiData = await fetchSectionDataCached(sid, fetchFn);
    if (!apiData) {
      errors.push(
        `[section_id=${sid}] Could not fetch section data from QMS API `
        + 'for section_title validation.',
      );
      continue;
    }
    const apiTitle = cellStr(apiData.section_title);
    if (!apiTitle) {
      errors.push(`[section_id=${sid}] No section_title in API response.`);
      continue;
    }
    const xmlTitle = cellStr(section.section_title);
    if (xmlTitle !== apiTitle) {
      errors.push(
        `[section_id=${sid}] section_title from XML (${pyRepr(xmlTitle)}) `
        + `does not match API section_title (${pyRepr(apiTitle)}).`,
      );
    }
  }
  return errors;
}

function metasessionFieldValues(metasessionData) {
  const subjectObj = metasessionData.subject || {};
  const languageObj = metasessionData.language || {};
  const countryObj = metasessionData.country || {};
  const gradeObj = metasessionData.grade || {};
  const termObj = metasessionData.term || {};
  return {
    subject_id: String(subjectObj.id ?? ''),
    subject_name: String(subjectObj.name ?? ''),
    subject_language_iso_code: String(languageObj.iso_code ?? ''),
    term_code: termObj && typeof termObj === 'object' ? `t${termObj.id ?? ''}` : '',
    grade_id: String(gradeObj.id ?? ''),
    grade_url_text: String(gradeObj.url_text ?? ''),
    country_localization_key: String(countryObj.name ?? ''),
    country_iso_code: String(countryObj.iso_code ?? ''),
    language_name: String(languageObj.name ?? ''),
  };
}

function fieldCheckRows(sectionData, metasessionData) {
  const metaVals = metasessionFieldValues(metasessionData);
  const specs = [
    ['subject_id', 'subject_id', 'subject.id'],
    ['subject_name', 'subject_name', 'subject.name'],
    ['subject_language_iso_code', 'subject_language_iso_code', 'language.iso_code'],
    ['term_code', 'term_code', 'term.id (as t{id})'],
    ['grade_id', 'grade_id', 'grade.id'],
    ['grade_url_text', 'grade_url_text', 'grade.url_text'],
    ['country_localization_key', 'country_localization_key', 'country.name'],
    ['country_iso_code', 'country_iso_code', 'country.iso_code'],
    ['language_name', 'language_name', 'language.name'],
  ];
  const rows = [];
  for (const [secField, metaKey, metaLabel] of specs) {
    const secVal = sectionData[secField];
    const metaVal = metaVals[metaKey] || '';
    const secStr = String(secVal || '').trim();
    const metaStr = String(metaVal || '').trim();
    let status = 'MISMATCH';
    if (!secStr && !metaStr) status = 'SKIP';
    else if (!secStr || !metaStr) status = 'SKIP';
    else if (secStr.toLowerCase() === metaStr.toLowerCase()) status = 'OK';
    rows.push({
      section_label: `section.${secField}`,
      metasession_label: `metasession.${metaLabel}`,
      section_value: secStr || '(empty)',
      metasession_value: metaStr || '(empty)',
      status,
    });
  }
  return rows;
}

function formatExtraApiQuestionError(sectionId, unusedQids) {
  const maxShow = 200;
  const shown = unusedQids.slice(0, maxShow);
  const suffix = unusedQids.length > maxShow
    ? ` (and ${unusedQids.length - maxShow} more)`
    : '';
  return (
    `[section_id=${sectionId}] ${unusedQids.length} question_id(s) in section API `
    + `but not used in this session: ${pyListRepr(shown)}${suffix}`
  );
}

async function validateOneSection(section, { metasessionId, metasessionData, fetchFn }) {
  const errors = [];
  const warnings = [];
  const sectionId = section.section_id;
  if (!isSectionId(sectionId)) {
    return [[`Section has invalid or missing section_id: ${pyRepr(sectionId)}`], warnings];
  }
  const sectionData = await fetchSectionDataCached(sectionId, fetchFn);
  if (sectionData == null) {
    errors.push(`[section_id=${sectionId}] Could not fetch section data from QMS API.`);
  }
  if (metasessionData == null) {
    errors.push(`[metasession_id=${metasessionId}] Could not fetch metasession data from API.`);
  }
  const sectionType = normalizeSectionType(section.section_type);
  const usedUnique = [...new Set((section.used_question_ids || []).filter(Boolean))].sort();
  const skipQuestionCheck = skipSectionQuestionValidation(sectionType);
  if (sectionData == null || metasessionData == null) return [errors, warnings];

  const fieldRows = fieldCheckRows(sectionData, metasessionData);
  for (const row of fieldRows) {
    if (row.status === 'MISMATCH') {
      errors.push(
        `[section_id=${sectionId}] Mismatch: ${row.section_label}=`
        + `${pyRepr(row.section_value)} vs ${row.metasession_label}=`
        + `${pyRepr(row.metasession_value)}`,
      );
    }
  }

  let apiQuestionIds = new Set();
  const rawQids = sectionData.question_ids;
  if (Array.isArray(rawQids)) apiQuestionIds = new Set(rawQids.map((q) => String(q)));

  if (!skipQuestionCheck) {
    const missingQids = usedUnique.filter((q) => !apiQuestionIds.has(q));
    const unusedInXml = [...apiQuestionIds].filter((q) => !usedUnique.includes(q)).sort();
    if (missingQids.length) {
      errors.push(
        `[section_id=${sectionId}] ${missingQids.length} question_id(s) used in XML `
        + `but NOT in section.question_ids: ${pyListRepr(missingQids)}`,
      );
    }
    if (unusedInXml.length) {
      errors.push(formatExtraApiQuestionError(sectionId, unusedInXml));
    }
  }
  return [errors, warnings];
}

export async function validateSectionsFromXml(
  root,
  slides,
  { metasessionId, xmlLabel = '', fetchFn },
) {
  const mid = cellStr(metasessionId) || cellStr(getAttr(root, 'metasession_id'));
  if (!mid || !/^\d+$/.test(mid)) {
    return [['Could not determine metasession_id for section validation.'], []];
  }
  const coverageErrors = validateXmlSectionCoverage(root, slides);
  if (coverageErrors.length) return [coverageErrors, []];

  const sections = collectSectionsFromXml(root, slides);
  const titleErrors = await validateSectionTitlesFromXml(sections, fetchFn);
  if (titleErrors.length) return [titleErrors, []];

  const metasessionData = await fetchMetasessionDataCached(mid, fetchFn);
  const allErrors = [];
  const allWarnings = [];
  for (const section of sections) {
    const [errs, warns] = await validateOneSection(section, {
      metasessionId: mid,
      metasessionData,
      fetchFn,
    });
    allErrors.push(...errs);
    allWarnings.push(...warns);
  }
  return [allErrors, allWarnings];
}
