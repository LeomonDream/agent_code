const DB_NAME = "DailyQuotesDB";
const DB_VERSION = 1;
const STORE = "quotes";

const today = new Date();
let viewYear = today.getFullYear();
let viewMonth = today.getMonth();
let selectedDate = toISODate(today);

const el = (id) => document.getElementById(id);
const quoteText = el("quoteText");
const quoteAuthor = el("quoteAuthor");
const quoteCN = el("quoteCN");
const quoteBG = el("quoteBG");
const quoteURL = el("quoteURL");
const quoteCard = el("quoteCard");
const quotePrev = el("quotePrev");
const quoteNext = el("quoteNext");
const quoteCanvas = el("quoteCanvas");
const quoteWebgl = el("quoteWebgl");
const todayLabel = el("todayLabel");
const monthLabel = el("monthLabel");
const calendarGrid = el("calendarGrid");
const dateInput = el("dateInput");
const enInput = el("enInput");
const nameInput = el("nameInput");
const cnInput = el("cnInput");
const bgInput = el("bgInput");
const urlInput = el("urlInput");
const statusEl = el("status");
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let webglReady = false;
let glScene;
let glCamera;
let glRenderer;
let glMesh;
let glMaterial;
let glFrontTexture;
let glBackTexture;
let glProgress = 0;
let glDirection = 1;
let glAnimating = false;
let glClock;
let glCurrentQuote = null;

function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseISODate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function shiftISODate(isoDate, deltaDays) {
  const date = parseISODate(isoDate);
  date.setDate(date.getDate() + deltaDays);
  return toISODate(date);
}

async function navigateQuote(date, direction) {
  if (date === selectedDate) return;
  await loadQuote(date);
}

function formatHuman(date) {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatMonth(year, month) {
  const d = new Date(year, month, 1);
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "date" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const result = fn(store);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
  });
}

async function getQuote(date) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const request = store.get(date);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function putQuote(quote) {
  return withStore("readwrite", (store) => store.put(quote));
}

async function getAllDates() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const dates = [];
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        dates.push(cursor.key);
        cursor.continue();
      } else {
        resolve(dates);
      }
    };
    cursorReq.onerror = () => reject(cursorReq.error);
  });
}

async function seedIfEmpty() {
  const dates = await getAllDates();
  if (dates.length > 0) return;

  const samples = [
    {
      date: toISODate(new Date(today.getFullYear(), today.getMonth(), today.getDate())),
      text: "Clarity is the kindness we give our future selves.",
      author: "Hannah Arendt",
      cn: "清晰是我们送给未来自己的善意。",
      bg: "A reminder to write, plan, and speak with care so that tomorrow feels less foggy.",
      url: "",
    },
    {
      date: toISODate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)),
      text: "Small steps become a long road when taken every day.",
      author: "Maya Angelou",
      cn: "每天迈出的小步，终会铺成漫长的道路。",
      bg: "Consistency is not loud, but it is powerful; progress is often quiet and cumulative.",
      url: "",
    },
    {
      date: toISODate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2)),
      text: "We do not find the path; we make it by walking.",
      author: "James Baldwin",
      cn: "道路不是被找到的，而是被一步步走出来的。",
      bg: "This line frames action as the origin of direction, not its consequence.",
      url: "",
    },
  ];

  for (const item of samples) {
    await putQuote(item);
  }
}

function isWebglAvailable() {
  try {
    const testCanvas = document.createElement("canvas");
    return !!(testCanvas.getContext("webgl") || testCanvas.getContext("experimental-webgl"));
  } catch {
    return false;
  }
}

function createQuoteTexture(quote) {
  const canvas = document.createElement("canvas");
  const width = 1024;
  const height = 640;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const paddingX = 64;
  let cursorY = 80;
  const maxWidth = width - paddingX * 2;

  ctx.fillStyle = "#1d1d1b";
  ctx.font = "48px 'Cormorant Garamond', serif";
  cursorY = drawWrappedText(ctx, `“${quote.text || ""}”`, paddingX, cursorY, maxWidth, 58);

  ctx.fillStyle = "#2f6f5e";
  ctx.font = "600 16px 'Space Grotesk', sans-serif";
  cursorY += 8;
  ctx.fillText(quote.author || "", paddingX, cursorY);

  cursorY += 24;
  ctx.strokeStyle = "#e2ddd3";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(paddingX, cursorY);
  ctx.lineTo(width - paddingX, cursorY);
  ctx.stroke();

  cursorY += 24;
  ctx.fillStyle = "#1d1d1b";
  ctx.font = "20px 'Space Grotesk', sans-serif";
  cursorY = drawWrappedText(ctx, quote.cn || "", paddingX, cursorY, maxWidth, 30);

  ctx.fillStyle = "#6f6a62";
  ctx.font = "16px 'Space Grotesk', sans-serif";
  cursorY = drawWrappedText(ctx, quote.bg || "", paddingX, cursorY + 8, maxWidth, 24);

  if (quote.url) {
    ctx.fillStyle = "#2f6f5e";
    ctx.font = "14px 'Space Grotesk', sans-serif";
    ctx.fillText(quote.url, paddingX, height - 40);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.includes(" ") ? text.split(" ") : text.split("");
  let line = "";
  let cursorY = y;
  for (let i = 0; i < words.length; i += 1) {
    const testLine = `${line}${words[i]} `;
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && i > 0) {
      ctx.fillText(line.trim(), x, cursorY);
      line = `${words[i]} `;
      cursorY += lineHeight;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line.trim(), x, cursorY);
  return cursorY + lineHeight;
}

function setupWebgl() {
  if (!quoteCanvas || !quoteWebgl || !window.THREE || prefersReducedMotion.matches) return;
  if (!isWebglAvailable()) return;

  quoteCard.classList.add("is-webgl");

  glRenderer = new THREE.WebGLRenderer({ canvas: quoteCanvas, antialias: true, alpha: true });
  glRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  glRenderer.setSize(quoteWebgl.clientWidth, quoteWebgl.clientHeight, false);
  glRenderer.outputColorSpace = THREE.SRGBColorSpace;

  glScene = new THREE.Scene();
  const width = quoteWebgl.clientWidth;
  const height = quoteWebgl.clientHeight;
  glCamera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
  glCamera.position.set(0, 0.8, 5.8);
  glCamera.lookAt(0, -0.1, 0);

  const geometry = new THREE.PlaneGeometry(5.2, 3.2, 100, 20);
  glMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uFront: { value: null },
      uBack: { value: null },
      uProgress: { value: 0 },
      uDirection: { value: 1 },
    },
    vertexShader: `
      uniform float uProgress;
      uniform float uDirection;
      varying vec2 vUv;
      varying float vShade;
      const float PI = 3.14159265;
      void main() {
        vUv = uv;
        vec3 pos = position;
        vShade = 0.0;
        float t = uProgress;
        if (t < 0.001) {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          return;
        }
        float hw = 2.6;
        float hh = 1.6;
        float yNorm = clamp((pos.y + hh) / (2.0 * hh), 0.0, 1.0);
        float tLocal = clamp(t - yNorm * 0.35 * t, 0.0, 1.0);
        float R = mix(0.6, 0.05, tLocal * tLocal);
        float foldX;
        if (uDirection > 0.0) {
          foldX = mix(hw + 0.01, -hw - 1.5, tLocal);
        } else {
          foldX = mix(-hw - 0.01, hw + 1.5, tLocal);
        }
        float d;
        if (uDirection > 0.0) {
          d = pos.x - foldX;
        } else {
          d = foldX - pos.x;
        }
        if (d > 0.0) {
          float theta = d / R;
          if (theta <= PI) {
            float sinT = sin(theta);
            float cosT = cos(theta);
            if (uDirection > 0.0) {
              pos.x = foldX + R * sinT;
            } else {
              pos.x = foldX - R * sinT;
            }
            pos.z = R * (1.0 - cosT);
            vShade = (1.0 - cosT) * 0.5;
          } else {
            float excess = (theta - PI) * R;
            if (uDirection > 0.0) {
              pos.x = foldX - excess;
            } else {
              pos.x = foldX + excess;
            }
            pos.z = max(2.0 * R - 0.01, 0.0);
            vShade = 0.15;
          }
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uFront;
      uniform sampler2D uBack;
      varying vec2 vUv;
      varying float vShade;
      void main() {
        vec4 front = texture2D(uFront, vUv);
        vec4 back = texture2D(uBack, vec2(1.0 - vUv.x, vUv.y));
        vec4 color = gl_FrontFacing ? front : back;
        float shadow = 1.0 - vShade * 0.55;
        float highlight = smoothstep(0.35, 0.5, vShade) * smoothstep(0.65, 0.5, vShade) * 0.15;
        color.rgb = color.rgb * shadow + highlight;
        if (!gl_FrontFacing) color.rgb *= 0.92;
        gl_FragColor = color;
      }
    `,
    side: THREE.DoubleSide,
  });

  glMesh = new THREE.Mesh(geometry, glMaterial);
  glMesh.rotation.x = -0.08;
  glScene.add(glMesh);
  glClock = new THREE.Clock();

  window.addEventListener("resize", () => {
    if (!glRenderer || !glCamera) return;
    const w = quoteWebgl.clientWidth;
    const h = quoteWebgl.clientHeight;
    glRenderer.setSize(w, h, false);
    glCamera.aspect = w / h;
    glCamera.updateProjectionMatrix();
    glCamera.lookAt(0, -0.1, 0);
  });

  webglReady = true;
}

function renderWebglFrame() {
  if (!glRenderer || !glScene || !glCamera) return;
  glRenderer.render(glScene, glCamera);
}

async function startWebglFlip(targetDate, direction) {
  if (!webglReady || glAnimating) {
    await loadQuote(targetDate);
    return;
  }
  const targetQuote = (await getQuote(targetDate)) || {
    date: targetDate,
    text: "No quote for this date yet.",
    author: "",
    cn: "暂无中文内容。",
    bg: "Add a quote in the database panel to publish it.",
    url: "",
  };

  if (!glFrontTexture) {
    glFrontTexture = createQuoteTexture(glCurrentQuote || targetQuote);
  }
  glBackTexture = createQuoteTexture(targetQuote);
  glMaterial.uniforms.uFront.value = glFrontTexture;
  glMaterial.uniforms.uBack.value = glBackTexture;
  glProgress = 0;
  glDirection = direction === "left" ? -1 : 1;
  glMaterial.uniforms.uDirection.value = glDirection;
  glAnimating = true;

  const duration = 800;
  const start = performance.now();
  const tick = (now) => {
    const linear = Math.min((now - start) / duration, 1);
    const t = linear < 0.5
      ? 4 * linear * linear * linear
      : 1 - Math.pow(-2 * linear + 2, 3) / 2;
    glProgress = t;
    glMaterial.uniforms.uProgress.value = glProgress;
    renderWebglFrame();
    if (linear < 1) {
      requestAnimationFrame(tick);
    } else {
      glAnimating = false;
      glFrontTexture.dispose();
      glFrontTexture = glBackTexture;
      glBackTexture = null;
      loadQuote(targetDate);
      glMaterial.uniforms.uProgress.value = 0;
      renderWebglFrame();
    }
  };
  requestAnimationFrame(tick);
}

function setQuoteView(quote, date) {
  if (!quote) {
    quoteText.textContent = "No quote for this date yet.";
    quoteAuthor.textContent = "";
    quoteCN.textContent = "暂无中文内容。";
    quoteBG.textContent = "Add a quote in the database panel to publish it.";
    quoteURL.textContent = "";
    statusEl.textContent = "";
    return;
  }

  quoteText.textContent = `“${quote.text}”`;
  quoteAuthor.textContent = quote.author;
  quoteCN.textContent = quote.cn;
  quoteBG.textContent = quote.bg;
  if (quote.url) {
    quoteURL.innerHTML = `Note: <a href="${quote.url}" target="_blank" rel="noopener noreferrer">${quote.url}</a>`;
  } else {
    quoteURL.textContent = "";
  }
  statusEl.textContent = `Loaded quote for ${date}.`;
}

async function loadQuote(date) {
  selectedDate = date;
  dateInput.value = date;
  const quote = await getQuote(date);
  const resolvedQuote =
    quote ||
    ({
      date,
      text: "No quote for this date yet.",
      author: "",
      cn: "暂无中文内容。",
      bg: "Add a quote in the database panel to publish it.",
      url: "",
    });
  setQuoteView(quote, date);
  fillForm(quote, date);
  if (webglReady) {
    glCurrentQuote = resolvedQuote;
    if (!glFrontTexture) {
      glFrontTexture = createQuoteTexture(resolvedQuote);
      glMaterial.uniforms.uFront.value = glFrontTexture;
      glMaterial.uniforms.uBack.value = glFrontTexture;
      renderWebglFrame();
    } else if (!glAnimating) {
      glFrontTexture.dispose();
      glFrontTexture = createQuoteTexture(resolvedQuote);
      glMaterial.uniforms.uFront.value = glFrontTexture;
      glMaterial.uniforms.uBack.value = glFrontTexture;
      renderWebglFrame();
    }
  }
  await renderCalendar();
}

function fillForm(quote, date) {
  dateInput.value = date;
  enInput.value = quote?.text || "";
  nameInput.value = quote?.author || "";
  cnInput.value = quote?.cn || "";
  bgInput.value = quote?.bg || "";
  urlInput.value = quote?.url || "";
}

function dayIndexMondayFirst(date) {
  const day = date.getDay();
  return (day + 6) % 7;
}

async function renderCalendar() {
  monthLabel.textContent = formatMonth(viewYear, viewMonth);
  calendarGrid.innerHTML = "";

  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const leadingEmpty = dayIndexMondayFirst(firstOfMonth);

  const datesWithQuotes = new Set(await getAllDates());

  for (let i = 0; i < leadingEmpty; i += 1) {
    const empty = document.createElement("div");
    empty.className = "day is-empty";
    calendarGrid.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(viewYear, viewMonth, day);
    const iso = toISODate(date);
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "day";
    cell.textContent = day.toString();
    if (iso === toISODate(today)) cell.classList.add("is-today");
    if (iso === selectedDate) cell.classList.add("is-selected");
    if (datesWithQuotes.has(iso)) cell.classList.add("has-quote");
    cell.addEventListener("click", () => navigateQuote(iso));
    calendarGrid.appendChild(cell);
  }
}

function setupEvents() {
  el("prevMonth").addEventListener("click", () => {
    viewMonth -= 1;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear -= 1;
    }
    renderCalendar();
  });

  if (quotePrev && quoteNext) {
    quotePrev.addEventListener("click", () => {
      const target = shiftISODate(selectedDate, -1);
      navigateQuote(target, "left");
    });

    quoteNext.addEventListener("click", () => {
      const target = shiftISODate(selectedDate, 1);
      navigateQuote(target, "right");
    });
  }

  el("nextMonth").addEventListener("click", () => {
    viewMonth += 1;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear += 1;
    }
    renderCalendar();
  });

  el("quoteForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      date: dateInput.value,
      text: enInput.value.trim(),
      author: nameInput.value.trim(),
      cn: cnInput.value.trim(),
      bg: bgInput.value.trim(),
      url: urlInput.value.trim(),
    };
    await putQuote(payload);
    statusEl.textContent = "Saved. Quote updated in database.";
    await loadQuote(payload.date);
  });

  el("clearBtn").addEventListener("click", () => {
    fillForm(null, selectedDate);
    statusEl.textContent = "Cleared form (no data removed).";
  });
}

async function init() {
  todayLabel.textContent = formatHuman(today);
  await seedIfEmpty();
  setupEvents();
  await loadQuote(selectedDate);
}

window.addEventListener('load', init);
