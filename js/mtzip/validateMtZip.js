/** Browser clone of MT_Validation/validate_mt.py `all` mode. */

import { loadSkippingValidationsByMetasession } from '../shared/skippingValidations.js';
import { permissionsForMetasession } from '../shared/sessionCsv.js';
import { getAttr, parseMetasessionXml } from './mtZipDom.js';
import {
  collectAllQuestions,
  collectSlides,
  validateEssayQuestions,
  validateExam,
  validateMetasession,
  validateMetasessionTitle,
  validateNonliveQuestionFormats,
  validateQuestionIds,
  validateQuestionsWithApi,
  validateSeasonFromCourseType,
  validateSectionSlides,
  validateSections,
  validateSlideGroups,
  validateSlideNumberSequence,
  validateSlidesGeneral,
  validateThankYou,
  validateWellDone,
  validateWorksheets,
} from './mtZipXmlRules.js';
import { splitQuestionIdForApi, validateSessionContentRulesFromXml } from './mtZipContentRules.js';
import { validateSectionsFromXml } from './mtZipSectionApi.js';
import {
  computeExpectedPages,
  findSessionPdfEntry,
  validateVideoMp4,
  validateZipPairs,
} from './mtZipPackageChecks.js';
import { countPdfPages } from './pdfPageCount.js';
import {
  clearMtZipApiCaches,
  fetchMetasessionDataCached,
  fetchQuestionMetadataFromApi,
} from './mtZipApis.js';
import {
  formatMtReportLines,
  formatVerboseLines,
  permissionInfoLines,
  writeFilterableReports,
} from './mtZipReports.js';

function zipBasename(name) {
  return String(name || '').split(/[/\\]/).pop();
}

function sessionIdFromZipName(filename) {
  const base = zipBasename(filename);
  const match = base.match(/^(\d{12})_mt\.zip$/i);
  return match ? match[1] : null;
}

async function loadRootFromZip(sessionId, zip) {
  const xmlName = `${sessionId}.xml`;
  const matches = Object.keys(zip.files).filter((name) => name.endsWith(xmlName) && !zip.files[name].dir);
  if (!matches.length) return [null, `XML file not found: ${xmlName}`];
  try {
    const text = await zip.files[matches[0]].async('string');
    return parseMetasessionXml(text);
  } catch (err) {
    return [null, `XML is not well-formed: ${err.message || err}`];
  }
}

async function fetchContentRuleMetadata(root, fetchFn) {
  const metadataById = {};
  const seen = new Set();
  const elems = [
    ...root.getElementsByTagName('slide'),
    ...root.getElementsByTagName('question'),
  ];
  for (const elem of elems) {
    const qid = getAttr(elem, 'question_id');
    const [baseId] = splitQuestionIdForApi(qid);
    if (!baseId || !/^\d{12}$/.test(baseId) || seen.has(baseId)) continue;
    seen.add(baseId);
    const [status, payload] = await fetchQuestionMetadataFromApi(baseId, fetchFn);
    if (status === 'ok' && payload && typeof payload === 'object') {
      metadataById[baseId] = payload;
    }
  }
  return metadataById;
}

export async function runValidation(sessionId, file, {
  zip,
  useApi = true,
  permissionsByMeta = null,
  fetchFn,
}) {
  const result = {
    session_id: sessionId,
    source_file: file?.name || `${sessionId}_mt.zip`,
    status: 'unknown',
    errors: [],
    expected_pages: null,
    actual_pages: null,
    difference: null,
    pdf_filename: null,
    slide_breakdown: null,
    metadata: {},
    permission_info: [],
    steps: [],
  };
  const addStep = (name, errs) => {
    result.steps.push([name, errs]);
    result.errors.push(...errs);
  };

  if (!zip) {
    result.status = 'invalid';
    result.errors.push('Invalid ZIP file');
    return result;
  }

  const [root, err] = await loadRootFromZip(sessionId, zip);
  if (!root) {
    result.status = 'invalid';
    result.errors.push(err);
    return result;
  }

  const slides = collectSlides(root);
  const allQuestions = collectAllQuestions(root, slides);
  const [metaErrors, metadata] = validateMetasession(root);
  result.metadata = metadata;
  const language = metadata.language;
  const metasessionType = metadata.metasession_type;
  const metasessionId = metadata.metasession_id || root.getAttribute('metasession_id') || sessionId;
  const permissionCtx = permissionsForMetasession(permissionsByMeta, metasessionId);
  result.permission_info = permissionInfoLines(permissionCtx);

  if (useApi) {
    const metasessionApiData = await fetchMetasessionDataCached(metasessionId, fetchFn);
    metaErrors.push(...validateSeasonFromCourseType(metadata, metasessionApiData));
  }
  addStep('Step 1 - <metasession>', metaErrors);
  addStep('Step 2 - <metasession_title>', validateMetasessionTitle(root));
  addStep('Step 3a - <slide_group>', validateSlideGroups(root));
  addStep('Step 3/4 - slides (general/title/toc)', validateSlidesGeneral(slides));
  addStep('Step 3b - slide_number sequence', validateSlideNumberSequence(root));
  addStep('Step 5 - <section>', validateSections(root, metasessionType, permissionCtx));

  if (useApi) {
    const [sectionApiErrors] = await validateSectionsFromXml(root, slides, {
      metasessionId,
      xmlLabel: `${sessionId}.xml`,
      fetchFn,
    });
    addStep('Step 5b - section API validation', sectionApiErrors);
  } else {
    result.steps.push(['Step 5b - section API validation', ['(skipped)']]);
  }

  const contentRuleMetadata = useApi ? await fetchContentRuleMetadata(root, fetchFn) : null;
  addStep(
    'Step 5c - session content rules',
    validateSessionContentRulesFromXml(root, {
      xmlMetasessionType: metasessionType,
      metadataById: contentRuleMetadata,
      grade: metadata.grade || '',
      subject: metadata.subject || '',
      permissions: permissionCtx,
    }),
  );

  addStep('Step 6 - section slides', validateSectionSlides(slides, language));
  addStep('Step 7 - <worksheet>', validateWorksheets(root));
  addStep('Step 8 - <essay_questions>', validateEssayQuestions(root));
  addStep('Step 9 - thank-you slide', validateThankYou(slides, language));
  addStep('Step 9b - well-done slide', validateWellDone(slides, language));
  addStep('Step 10 - <exam>', validateExam(root, metasessionType));
  addStep('Step 11 - question IDs', validateQuestionIds(slides));
  addStep('Step 11b - worksheet/essay/exam question IDs', validateNonliveQuestionFormats(allQuestions));

  if (useApi) {
    addStep(
      'Step 12 - API validation (all questions)',
      await validateQuestionsWithApi(allQuestions, metadata, (baseId) => (
        fetchQuestionMetadataFromApi(baseId, fetchFn)
      )),
    );
  } else {
    result.steps.push(['Step 12 - API validation (all questions)', ['(skipped)']]);
  }

  addStep('Step 13 - tex/pdf pairs', validateZipPairs(zip, slides));
  addStep('Step 13 - video mp4 files', validateVideoMp4(zip, slides));

  const [expectedPages, breakdown] = computeExpectedPages(slides);
  result.expected_pages = expectedPages;
  result.slide_breakdown = breakdown;
  const [pdfName, pdfFindErr] = findSessionPdfEntry(zip, sessionId);
  result.pdf_filename = pdfName ? pdfName.split('/').pop() : null;
  const pageErrors = [];
  if (pdfFindErr) {
    pageErrors.push(pdfFindErr);
  } else {
    try {
      const bytes = await zip.files[pdfName].async('uint8array');
      const actualPages = await countPdfPages(bytes);
      if (actualPages == null) {
        pageErrors.push('Failed to read PDF pages');
      } else {
        result.actual_pages = actualPages;
        result.difference = actualPages - expectedPages;
        if (actualPages !== expectedPages) {
          pageErrors.push(
            `PDF page count mismatch (expected ${expectedPages}, got ${actualPages})`,
          );
        }
      }
    } catch {
      pageErrors.push('Failed to read PDF pages');
    }
  }
  addStep('Step 13 - PDF page count', pageErrors);

  result.status = result.errors.length ? 'invalid' : 'valid';
  return result;
}

function discoverMtFiles(files) {
  const byId = new Map();
  for (const file of files) {
    const sid = sessionIdFromZipName(file.name);
    if (sid) byId.set(sid, file);
  }
  return [...byId.keys()].sort().map((sid) => [sid, byId.get(sid)]);
}

export async function validateAllMtArchives({
  files,
  fetchFn,
  googleSheets,
  log,
  verbose = false,
  JSZipCtor = window.JSZip,
}) {
  const started = performance.now();
  log('🔍 Validating all MT archives...');
  const [permissionsByMeta, permErrors] = await loadSkippingValidationsByMetasession(googleSheets);
  if (permErrors.length) {
    log('❌ Could not load skipping_validations permissions:');
    for (const error of permErrors) log(`   • ${error}`);
    return { processed: 0, validCount: 0, invalidCount: 0, results: [], reports: null };
  }
  log(`🔐 Loaded skipping_validations permissions for ${permissionsByMeta.size} session(s)`);

  clearMtZipApiCaches();

  const dropped = [...files];
  const named = dropped.filter((f) => /_mt\.zip$/i.test(zipBasename(f.name)));
  const discovered = discoverMtFiles(named);
  if (!discovered.length) {
    log('❌ No MT ZIP files found');
    return { processed: 0, validCount: 0, invalidCount: 0, results: [], reports: null };
  }

  for (const file of dropped) {
    const base = zipBasename(file.name);
    if (!/_mt\.zip$/i.test(base)) {
      log(`⚠️  ${base}: skipping (invalid session ID format)`);
      continue;
    }
    const sid = sessionIdFromZipName(base);
    if (!sid) log(`⚠️  ${base.replace(/_mt\.zip$/i, '')}: skipping (invalid session ID format)`);
  }

  const totalFiles = discovered.length;
  log(`📦 Found ${totalFiles} MT archive(s)`);
  log('='.repeat(70));

  const results = [];
  let validCount = 0;
  let processed = 0;
  for (let index = 0; index < discovered.length; index += 1) {
    const [sessionId, file] = discovered[index];
    log(`[${index + 1}/${totalFiles}] Checking MT ${sessionId} ...`);
    let zip = null;
    try {
      if (!JSZipCtor) throw new Error('JSZip not loaded');
      zip = await JSZipCtor.loadAsync(file);
    } catch {
      const bad = {
        session_id: sessionId,
        source_file: file.name,
        status: 'invalid',
        errors: ['Invalid ZIP file'],
        expected_pages: null,
        actual_pages: null,
        metadata: {},
        permission_info: [],
        steps: [],
      };
      results.push(bad);
      processed += 1;
      for (const line of formatMtReportLines(bad, `${index + 1}/${totalFiles}`)) log(line);
      log('-'.repeat(70));
      continue;
    }
    const result = await runValidation(sessionId, file, {
      zip,
      useApi: true,
      permissionsByMeta,
      fetchFn,
    });
    results.push(result);
    processed += 1;
    if (result.status === 'valid') validCount += 1;
    for (const line of formatMtReportLines(result, `${index + 1}/${totalFiles}`)) log(line);
    if (verbose) {
      for (const line of formatVerboseLines(result)) log(line);
    }
    log('-'.repeat(70));
  }

  const invalidCount = processed - validCount;
  const reports = writeFilterableReports(results);
  log('📋 ISSUES CSV: issues.csv');
  log('📋 SESSIONS CSV: sessions.csv');
  const cats = Object.entries(reports.categoryCounts).sort(([a], [b]) => a.localeCompare(b));
  if (cats.length) {
    log(`📊 Issue categories: ${cats.map(([k, v]) => `${k}=${v}`).join(', ')}`);
  }
  const elapsed = (performance.now() - started) / 1000;
  log('='.repeat(70));
  log(
    `📊 SUMMARY: ${validCount} valid | ${invalidCount} invalid | `
    + `${processed} total (${elapsed.toFixed(2)}s)`,
  );
  return { processed, validCount, invalidCount, results, reports };
}
