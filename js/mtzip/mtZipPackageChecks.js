/** Step 13: tex/pdf pairs, video mp4, expected PDF pages. */

export function zipNameList(zip) {
  return Object.keys(zip.files || {});
}

export function zipEntrySize(zip, name) {
  const entry = zip.files[name];
  if (!entry || entry.dir) return 0;
  const data = entry._data;
  if (data && typeof data.uncompressedSize === 'number') return data.uncompressedSize;
  if (typeof entry.uncompressedSize === 'number') return entry.uncompressedSize;
  return 1;
}

export function validateZipPairs(zip, slides) {
  const errors = [];
  const names = new Set(zipNameList(zip));
  const videoIds = new Set(
    slides.filter((s) => s.slide_role === 'video' && s.video_id).map((s) => s.video_id),
  );
  const folders = new Set();
  for (const name of names) {
    if (name.includes('/')) {
      const folder = name.split('/')[0];
      if (folder) folders.add(folder);
    }
  }
  for (const folder of [...folders].sort()) {
    if (videoIds.has(folder)) continue;
    const tex = `${folder}/${folder}.tex`;
    const pdf = `${folder}/${folder}.pdf`;
    const hasTex = names.has(tex);
    const hasPdf = names.has(pdf);
    if (hasTex && !hasPdf) {
      errors.push(`Subfolder '${folder}': has ${folder}.tex but missing ${folder}.pdf`);
    } else if (hasPdf && !hasTex) {
      errors.push(`Subfolder '${folder}': has ${folder}.pdf but missing ${folder}.tex`);
    }
  }
  return errors;
}

export function validateVideoMp4(zip, slides) {
  const errors = [];
  const names = zipNameList(zip);
  for (const s of slides) {
    if (s.slide_role !== 'video') continue;
    const label = s.slide_id || s.slide_number || '<unknown>';
    const folder = s.video_id;
    if (!folder) continue;
    const mp4Files = names.filter((name) => {
      const entry = zip.files[name];
      if (!entry || entry.dir) return false;
      if (!name.toLowerCase().endsWith('.mp4')) return false;
      return name.split('/')[0] === folder;
    });
    if (!mp4Files.length) {
      errors.push(`Video slide '${label}': folder '${folder}' has no .mp4 file`);
      continue;
    }
    if (!mp4Files.some((name) => zipEntrySize(zip, name) > 0)) {
      errors.push(
        `Video slide '${label}': .mp4 file is empty (0 KB): ${[...mp4Files].sort().join(', ')}`,
      );
    }
  }
  return errors;
}

export function computeExpectedPages(slides) {
  const breakdown = {
    title: 0,
    toc: 0,
    instructional: 0,
    video: 0,
    thank_you: 0,
    example: 0,
    interactive_example: 0,
  };
  for (const s of slides) {
    const role = s.slide_role;
    if (role in breakdown) breakdown[role] += 1;
  }
  const expected = breakdown.title + breakdown.toc + breakdown.instructional
    + breakdown.video + breakdown.thank_you;
  return [expected, breakdown];
}

export function findSessionPdfEntry(zip, sessionId) {
  const matches = zipNameList(zip).filter((name) => {
    const entry = zip.files[name];
    if (!entry || entry.dir) return false;
    if (!name.endsWith('.pdf')) return false;
    const base = name.split('/').pop();
    return base === `${sessionId}.pdf`;
  });
  if (!matches.length) return [null, `PDF file not found: ${sessionId}.pdf`];
  if (matches.length > 1) return [null, `Multiple PDFs found with name ${sessionId}.pdf`];
  return [matches[0], null];
}
