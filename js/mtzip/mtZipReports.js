/** issues.csv / sessions.csv from MT_Validation write_filterable_reports. */

export const ISSUE_FIELDS = [
  'session_id',
  'status',
  'stage',
  'issue_code',
  'severity',
  'category',
  'message',
  'suggested_action',
  'auto_fixable',
  'fixed',
  'source_file',
  'fix_status',
  'applied_fix',
  'not_fixable',
  'fix_failed',
  'needs_rerun_from_step',
];

function csvCell(value) {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function rowsToCsv(fields, rows) {
  const lines = [fields.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(fields.map((field) => csvCell(row[field])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function classifyIssue(message) {
  const text = (message || '').toLowerCase();
  if (
    text.includes('regular session must have between')
    || text.includes('regular section must have a worksheet')
    || text.includes('worksheet has')
    || text.includes('missing at least one example')
    || text.includes('missing at least two example')
    || text.includes('missing at least one interactive_example')
    || text.includes('missing at least two interactive_example')
    || (text.includes('missing at least') && text.includes('example question slide'))
    || text.includes('mcq share')
  ) {
    return 'session_content';
  }
  if (text.includes('slide_group')) return 'slide_group';
  if (
    text.includes('pdf page count')
    || text.includes('pdf file not found')
    || text.includes('failed to read pdf')
  ) {
    return 'pdf_page_count';
  }
  if (text.includes('video slide') && text.includes('.mp4')) return 'video_asset';
  if (
    text.includes('subfolder')
    || (text.includes('missing ') && (text.includes('.tex') || text.includes('.pdf')))
  ) {
    return 'tex_pdf_pair';
  }
  if (
    text.includes('section_id=')
    || text.includes('section api')
    || text.includes('section.question_ids')
  ) {
    return 'section_api';
  }
  if (text.includes('api request failed')) return 'qms_api';
  if (text.includes('does not exist (api returned 404)') || text.includes('type mismatch')) {
    return 'question_metadata';
  }
  if (
    text.includes('season')
    || text.includes('thank-you')
    || text.includes('well-done')
    || text.includes('section_title')
  ) {
    return 'season_title_metadata';
  }
  if (text.includes('html')) return 'html_generation';
  if (
    text.includes('metasession')
    || text.includes('xml')
    || text.includes('slide')
    || text.includes('worksheet')
    || text.includes('exam')
  ) {
    return 'xml_schema';
  }
  return 'xml_schema';
}

export function issueCodeFor(message) {
  const category = classifyIssue(message);
  const words = (message || '').match(/[a-zA-Z0-9]+/g) || [];
  const suffix = words.slice(0, 6).join('_').toLowerCase() || 'issue';
  return `${category}.${suffix}`.slice(0, 96);
}

export function isAutoFixableIssue(message) {
  const text = message || '';
  const patterns = [
    /metasession: 'season' should be/,
    /Thank-you slide '.+': slide_title should be/,
    /Well-done slide '.+': slide_title should be/,
    /\[section_id=\d{12}\] section_title from XML/,
    /(example|interactive_example) slide '.+': slide_id must equal question_id/,
    /Question [\d]+\.[\d]+ \(.+?\): type mismatch/,
  ];
  return patterns.some((pattern) => pattern.test(text));
}

export function suggestedActionFor(message, category) {
  if (isAutoFixableIssue(message)) {
    return 'Run or review Step 4b --invalid-handle; re-validate after applied fix.';
  }
  if (category === 'slide_group') {
    return 'Inspect package migration; verify XML group, slide folders, and TeX references.';
  }
  if (category === 'sheet_mapping') {
    return 'Check Google Sheets auth/quota and rerun migration after resolving mapping write.';
  }
  if (category === 'video_asset') {
    return 'Add a non-empty .mp4 to the video slide folder in the MT package, then rebuild.';
  }
  if (category === 'tex_pdf_pair') {
    return 'Inspect MT package folder contents; rebuild after fixing missing TeX/PDF pair.';
  }
  if (category === 'pdf_page_count') {
    return 'Compare XML counted presentation slides with rendered PDF pages; rebuild after correction.';
  }
  if (category === 'qms_api' || category === 'section_api' || category === 'question_metadata') {
    return 'Check API availability and source metadata; rerun validation if the API issue was transient.';
  }
  if (category === 'session_content') {
    return 'Review section structure/questions or add an approved skipping_validations permission tag.';
  }
  if (category === 'season_title_metadata') {
    return 'Review source metadata/title mismatch; Step 4b may fix known safe cases.';
  }
  return 'Manual review required; fix source package or XML, then rerun validation.';
}

export function issueRowsForResults(results) {
  const rows = [];
  for (const result of results) {
    const sessionId = result.session_id || '';
    const sourceFile = result.source_file || `${sessionId}_mt.zip`;
    for (const [stage, errs] of result.steps || []) {
      for (const message of errs) {
        if (!message || message === '(skipped)') continue;
        const category = classifyIssue(message);
        const autoFixable = isAutoFixableIssue(message);
        rows.push({
          session_id: sessionId,
          status: result.status || '',
          stage,
          issue_code: issueCodeFor(message),
          severity: 'error',
          category,
          message,
          suggested_action: suggestedActionFor(message, category),
          auto_fixable: autoFixable ? 'yes' : 'no',
          fixed: 'no',
          source_file: sourceFile,
          fix_status: '',
          applied_fix: '',
          not_fixable: '',
          fix_failed: '',
          needs_rerun_from_step: '',
        });
      }
    }
  }
  return rows;
}

export function writeFilterableReports(results) {
  const issueRows = issueRowsForResults(results);
  const issuesCsv = rowsToCsv(ISSUE_FIELDS, issueRows);
  const bySession = new Map();
  for (const row of issueRows) {
    if (!bySession.has(row.session_id)) bySession.set(row.session_id, {});
    const counts = bySession.get(row.session_id);
    counts[row.category] = (counts[row.category] || 0) + 1;
  }
  const categories = [...new Set(issueRows.map((row) => row.category))].sort();
  const summaryFields = [
    'session_id',
    'status',
    'type',
    'grade',
    'pages',
    'total_issues',
    'auto_fixable_issues',
    'manual_blockers',
    ...categories,
  ];
  const resultById = new Map(results.map((result) => [result.session_id || '', result]));
  const sessionRows = [];
  for (const sessionId of [...resultById.keys()].sort()) {
    const result = resultById.get(sessionId);
    const meta = result.metadata || {};
    const sessionIssueRows = issueRows.filter((row) => row.session_id === sessionId);
    const counts = bySession.get(sessionId) || {};
    const row = {
      session_id: sessionId,
      status: result.status || '',
      type: meta.metasession_type || '',
      grade: meta.grade || '',
      pages: `${result.expected_pages}/${result.actual_pages}`,
      total_issues: sessionIssueRows.length,
      auto_fixable_issues: sessionIssueRows.filter((r) => r.auto_fixable === 'yes').length,
      manual_blockers: sessionIssueRows.filter((r) => r.auto_fixable !== 'yes').length,
    };
    for (const category of categories) row[category] = counts[category] || 0;
    sessionRows.push(row);
  }
  const sessionsCsv = rowsToCsv(summaryFields, sessionRows);
  const categoryCounts = {};
  for (const row of issueRows) {
    categoryCounts[row.category] = (categoryCounts[row.category] || 0) + 1;
  }
  return { issuesCsv, sessionsCsv, categoryCounts };
}

export function permissionInfoLines(ctx) {
  if (!ctx) return [];
  const lines = [...(ctx.sessionTags || [])]
    .sort()
    .map((tag) => `permission_tag '${tag}' applied for this session.`);
  const sectionTags = ctx.sectionTags || new Map();
  for (const sectionId of [...sectionTags.keys()].sort()) {
    for (const tag of [...sectionTags.get(sectionId)].sort()) {
      lines.push(`permission_tag '${tag}' applied for section ${sectionId}.`);
    }
  }
  return lines;
}

export function formatMtReportLines(result, position = null) {
  const meta = result.metadata || {};
  const mtId = meta.metasession_id || result.session_id;
  const info = `${meta.metasession_type || '-'}, grade ${meta.grade || '-'}, `
    + `pages ${result.expected_pages}/${result.actual_pages}`;
  const prefix = position ? `[${position}] ` : '';
  const lines = [];
  const permLines = result.permission_info || [];
  if (result.status === 'valid') {
    lines.push(`${prefix}✅ MT ${mtId}: VALID  (${info})`);
    for (const line of permLines) lines.push(`     • ${line}`);
    return lines;
  }
  lines.push(
    `${prefix}❌ MT ${mtId}: INVALID  (${info})  -  ${result.errors.length} issue(s)`,
  );
  for (const line of permLines) lines.push(`     • ${line}`);
  for (const [, errs] of result.steps || []) {
    for (const err of errs) {
      if (err && err !== '(skipped)') lines.push(`     • ${err}`);
    }
  }
  return lines;
}

export function formatVerboseLines(result) {
  const sessionId = result.session_id;
  const lines = [
    `🔍 Validating session: ${sessionId}`,
    '='.repeat(70),
  ];
  const meta = result.metadata || {};
  if (Object.keys(meta).length) {
    lines.push(
      `   • MT / Metasession ID: ${meta.metasession_id || sessionId} `
      + `(number ${meta.metasession_number || '-'})`,
    );
    lines.push(
      `   • Type: ${meta.metasession_type} | Language: ${meta.language} `
      + `| Country: ${meta.country} | Grade: ${meta.grade} `
      + `| Season: ${meta.season}`,
    );
    lines.push(`   • Subject: ${meta.subject}`);
  }
  for (const info of result.permission_info || []) lines.push(`   • ${info}`);
  const breakdown = result.slide_breakdown;
  if (breakdown) {
    lines.push(
      `   • Slides: title=${breakdown.title}, toc=${breakdown.toc}, `
      + `instructional=${breakdown.instructional}, video=${breakdown.video}, `
      + `thank_you=${breakdown.thank_you}, example=${breakdown.example}, `
      + `interactive_example=${breakdown.interactive_example}`,
    );
  }
  lines.push(
    `   • Expected PDF pages: ${result.expected_pages} | Actual: ${result.actual_pages}`,
  );
  lines.push('-'.repeat(70));
  for (const [name, errs] of result.steps || []) {
    const realErrs = errs.filter((e) => e !== '(skipped)');
    if (errs.length === 1 && errs[0] === '(skipped)') {
      lines.push(`⏭️  ${name}: skipped`);
    } else if (!realErrs.length) {
      lines.push(`✅ ${name}`);
    } else {
      lines.push(`❌ ${name}:`);
      for (const e of realErrs) lines.push(`     • ${e}`);
    }
  }
  lines.push('='.repeat(70));
  if (result.status === 'valid') lines.push('✅ VALIDATION PASSED');
  else lines.push(`❌ VALIDATION FAILED (${result.errors.length} error(s))`);
  return lines;
}
