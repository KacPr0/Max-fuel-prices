const dotenv = require('dotenv');
const { checkAndPublish, logActivity, loadDatabase } = require('./scheduler');

// Load environment variables (.env in local environment, or injected from GitHub Secrets)
dotenv.config();

// Data YYYY-MM-DD w strefie czasowej Polski (runner GitHub Actions działa w UTC).
function warsawDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
}

// Ostatni przebieg dnia wg harmonogramu (Cloudflare: '0,30 8-15 * * MON-FRI' UTC).
// Liczymy wszystko od 15:30 UTC w górę, bo zapasowy harmonogram GitHuba bywa opóźniony.
function isLastRunOfDay() {
  const now = new Date();
  const h = now.getUTCHours(), m = now.getUTCMinutes();
  return h > 15 || (h === 15 && m >= 30);
}

// Poniedziałek Wielkanocny i Boże Ciało (YYYY-MM-DD), liczone od daty Wielkanocy (algorytm Meeusa).
function movableHolidays(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const fromEaster = days =>
    new Date(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1 + days)).toISOString().slice(0, 10);
  return [fromEaster(1), fromEaster(60)];
}

const FIXED_HOLIDAYS = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26'];

// Obwieszczenia ukazują się w dni robocze. W weekendy i święta brak nowych cen to norma.
function isWorkingDay(isoDate) {
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6
    && !FIXED_HOLIDAYS.includes(isoDate.slice(5))
    && !movableHolidays(Number(isoDate.slice(0, 4))).includes(isoDate);
}

async function run() {
  // Przebieg z Workera Cloudflare to workflow_dispatch z trigger=cloudflare, ale traktujemy go jak harmonogram.
  const isManual = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.BOT_TRIGGER !== 'cloudflare';
  const tomorrow = warsawDate(1);

  // Punkt 2: jeśli ceny na jutro są już opublikowane, nie ma czego sprawdzać.
  const db = loadDatabase();
  if (!isManual && db.lastPublishedMaxPriceDate >= tomorrow) {
    console.log(`[GITHUB ACTIONS] Ceny na ${db.lastPublishedMaxPriceDate} już opublikowane - pomijam sprawdzanie.`);
    process.exit(0);
  }

  logActivity('[GITHUB ACTIONS] Rozpoczęcie automatycznego przebiegu bota...');

  let result;
  try {
    result = await checkAndPublish();
  } catch (error) {
    result = { success: false, error: error.message };
    console.error(error);
  }

  logActivity(`[GITHUB ACTIONS] Zakończenie przebiegu. Sukces: ${result.success}`);
  if (result.postedMaxPrices) logActivity('[GITHUB ACTIONS] Opublikowano nowe ceny maksymalne.');

  // Punkt 1: zgłaszamy awarię kodem wyjścia, żeby GitHub wysłał maila o nieudanym workflow.
  // Żeby nie dostawać maila co 15 minut, przy cronie robimy to tylko w ostatnim przebiegu dnia.
  const problems = [];
  if (!result.success) problems.push(`błąd przebiegu: ${result.error}`);
  if (result.publishFailed) problems.push('publikacja nie powiodła się na żadnej platformie');

  const publishedTomorrow = loadDatabase().lastPublishedMaxPriceDate >= tomorrow;
  if (isManual && problems.length) {
    logActivity(`[GITHUB ACTIONS BŁĄD] ${problems.join('; ')}`);
    process.exit(1);
  }
  if (!isManual && isLastRunOfDay() && isWorkingDay(warsawDate()) && !publishedTomorrow) {
    problems.push(`do końca dnia nie opublikowano cen maksymalnych na ${tomorrow}`);
    logActivity(`[GITHUB ACTIONS BŁĄD] ${problems.join('; ')}`);
    process.exit(1);
  }
  if (problems.length) {
    logActivity(`[GITHUB ACTIONS] Problemy (ponowna próba w kolejnym przebiegu): ${problems.join('; ')}`);
  }
  process.exit(0);
}

run();
