/** QMS / metasession fetches for the MT ZIP tab (Python qms_api + question GET). */

import { qmsHeaders } from '../shared/constants.js';
import { fetchSectionData } from '../shared/sectionsApi.js';

const METASESSION_API_URL = 'https://admin.classes.nagwa.com/api/v1/metasessions/{metasession_id}/';
const METASESSION_API_KEY = 'KbykjcvM9ljLd8P3YQLxyenWmNmKOuryjZJFFYmMxIc';
const QUESTION_URL = 'https://qms-api.nagwa.com/v1/questions/{base_id}';

const questionCache = new Map();
const sectionCache = new Map();
const metasessionCache = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function clearMtZipApiCaches() {
  questionCache.clear();
  sectionCache.clear();
  metasessionCache.clear();
}

export async function fetchQuestionMetadataFromApi(baseId, fetchFn) {
  if (questionCache.has(baseId)) return questionCache.get(baseId);
  const url = QUESTION_URL.replace('{base_id}', baseId);
  let result = ['error', 'unknown error'];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers: qmsHeaders(),
      });
      if (response.status === 404) {
        result = ['notfound', null];
        break;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      result = ['ok', await response.json()];
      break;
    } catch (err) {
      result = ['error', String(err.message || err)];
      if (attempt < 2) await sleep(1500 * (attempt + 1));
    }
  }
  questionCache.set(baseId, result);
  return result;
}

export async function fetchSectionDataCached(sectionId, fetchFn) {
  const sid = String(sectionId || '').trim();
  if (!sid) return null;
  if (sectionCache.has(sid)) return sectionCache.get(sid);
  const data = await fetchSectionData(sid, { fetchFn, raiseOnError: false });
  sectionCache.set(sid, data ?? null);
  return sectionCache.get(sid);
}

export async function fetchMetasessionDataCached(metasessionId, fetchFn) {
  const mid = String(metasessionId || '').trim();
  if (!mid || !/^\d{12}$/.test(mid)) return null;
  if (metasessionCache.has(mid)) return metasessionCache.get(mid);
  const url = METASESSION_API_URL.replace('{metasession_id}', mid);
  let data = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers: {
          'X-API-KEY': METASESSION_API_KEY,
          Accept: 'application/json',
        },
      });
      if (response.ok) {
        const payload = await response.json();
        if (payload?.success && payload.data && typeof payload.data === 'object') {
          data = payload.data;
          break;
        }
      }
    } catch {
      /* retry */
    }
    if (attempt < 3) await sleep(2000);
  }
  metasessionCache.set(mid, data);
  return data;
}
