
"use strict";

// =============================================
// Mi Balance
// Fuente principal: movements.json en GitHub
// IndexedDB: almacenamiento complementario
// =============================================

const DB_NAME = "MiBalanceDB";
const DB_VERSION = 1;
const STORE = "movements";
const BACKUP_VERSION = 1;
const DATA_FILE = "./movements.json";

const CATEGORIES = {
  gasto: [
    "Alimentos y supermercado",
    "Vivienda",
    "Servicios",
    "Transporte",
    "Salud",
    "Educación",
    "Restaurantes",
    "Compras personales",
    "Entretenimiento",
    "Trabajo",
    "Otros gastos"
  ],
  ingreso: [
    "Sueldo",
    "Honorarios",
    "Negocio",
    "Rendimientos",
    "Reembolso",
    "Otros ingresos"
  ]
};

const $ = (id) => document.getElementById(id);

const form = $("movementForm");
const typeInput = $("type");
const amountInput = $("amount");
const categoryInput = $("category");
const dateInput = $("date");
const conceptInput = $("concept");
const paymentInput = $("paymentMethod");
const movementIdInput = $("movementId");
const saveButton = $("saveButton");
const cancelEditButton = $("cancelEdit");
const movementList = $("movementList");
const emptyMessage = $("emptyMessage");
const formMessage = $("formMessage");
const backupMessage = $("backupMessage");

let db = null;
let movements = [];
let dataSource = "GitHub";

const money = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN"
});

// =============================================
// UTILIDADES
// =============================================

function formatMoney(cents) {
  return money.format(cents / 100);
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function currentMonthString() {
  return localDateString().slice(0, 7);
}

function formatDate(value) {
  const parts = value.split("-").map(Number);

  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(new Date(parts[0], parts[1] - 1, parts[2]));
}

function newId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function setMessage(element, message, type = "") {
  element.textContent = message;
  element.className = `message ${type}`.trim();
}

function updateDataSource(label) {
  dataSource = label;

  const badge = document.querySelector(".local-badge");

  if (badge) {
    badge.textContent = label;
  }
}

// =============================================
// VALIDACIÓN DE DATOS
// =============================================

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  return date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day;
}

function validateMovement(record) {
  return record &&
    typeof record.id === "string" &&
    record.id.length > 0 &&
    ["ingreso", "gasto"].includes(record.type) &&
    Number.isSafeInteger(record.amountCents) &&
    record.amountCents > 0 &&
    isValidDate(record.date) &&
    typeof record.category === "string" &&
    record.category.length > 0 &&
    typeof record.concept === "string" &&
    typeof record.paymentMethod === "string" &&
    record.paymentMethod.length > 0 &&
    typeof record.createdAt === "string";
}

function validateBackup(backup) {
  if (
    !backup ||
    backup.app !== "Mi Balance" ||
    backup.version !== BACKUP_VERSION ||
    backup.currency !== "MXN" ||
    !Array.isArray(backup.movements)
  ) {
    throw new Error(
      "El archivo no tiene el formato de respaldo esperado."
    );
  }

  if (!backup.movements.every(validateMovement)) {
    throw new Error(
      "Hay movimientos inválidos en el archivo."
    );
  }

  const ids = backup.movements.map(record => record.id);

  if (new Set(ids).size !== ids.length) {
    throw new Error(
      "El archivo contiene identificadores duplicados."
    );
  }

  return backup.movements;
}

// =============================================
// INDEXEDDB: ALMACENAMIENTO OPCIONAL
// =============================================

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB no está disponible."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE, {
          keyPath: "id"
        });

        store.createIndex("date", "date", {
          unique: false
        });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(
        request.error || new Error("No se pudo abrir la base local.")
      );
    };

    request.onblocked = () => {
      reject(new Error("La base de datos está bloqueada."));
    };
  });
}

function getAllMovements() {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("No hay almacenamiento local disponible."));
      return;
    }

    const transaction = db.transaction(STORE, "readonly");
    const request = transaction.objectStore(STORE).getAll();

    request.onsuccess = () => {
      resolve(request.result || []);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

function replaceAllMovements(records) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("No hay almacenamiento local disponible."));
      return;
    }

    const transaction = db.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);

    store.clear();

    records.forEach(record => {
      store.put(record);
    });

    transaction.oncomplete = () => resolve();

    transaction.onerror = () => {
      reject(transaction.error);
    };

    transaction.onabort = () => {
      reject(
        transaction.error || new Error("No se pudo guardar la información.")
      );
    };
  });
}

// Guarda una copia local cuando el navegador lo permite.
// Nunca bloquea el funcionamiento de Mi Balance.

async function persistLocalData() {
  if (!db) {
    return false;
  }

  try {
    await replaceAllMovements(movements);
    return true;
  } catch (error) {
    console.warn("No se pudo actualizar la copia local:", error);
    return false;
  }
}

// =============================================
// CARGA DEL ARCHIVO MAESTRO DESDE GITHUB
// =============================================

async function loadRemoteData() {
  const response = await fetch(DATA_FILE, {
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(
      `No se pudo consultar movements.json (${response.status}).`
    );
  }

  const backup = await response.json();
  const records = validateBackup(backup);

  return {
    records,
    exportedAt: backup.exportedAt || null
  };
}

function recordsAreDifferent(first, second) {
  const normalize = records => JSON.stringify(
    [...records].sort((a, b) => a.id.localeCompare(b.id))
  );

  return normalize(first) !== normalize(second);
}

// =============================================
// CATEGORÍAS
// =============================================

function refreshCategoryOptions(selected = "") {
  const options = CATEGORIES[typeInput.value];

  categoryInput.replaceChildren();

  options.forEach(category => {
    const option = document.createElement("option");

    option.value = category;
    option.textContent = category;

    categoryInput.append(option);
  });

  if (selected && options.includes(selected)) {
    categoryInput.value = selected;
  }
}

// =============================================
// RESUMEN FINANCIERO
// =============================================

function getMovementTotals(records) {
  return records.reduce((totals, record) => {
    if (record.type === "ingreso") {
      totals.income += record.amountCents;
    } else {
      totals.expenses += record.amountCents;
    }

    return totals;
  }, {
    income: 0,
    expenses: 0
  });
}

function renderSummary() {
  const totals = getMovementTotals(movements);
  const month = currentMonthString();

  const monthRecords = movements.filter(record =>
    record.date.startsWith(month)
  );

  const monthTotals = getMovementTotals(monthRecords);

  const balance = totals.income - totals.expenses;

  $("currentBalance").textContent = formatMoney(balance);
  $("monthIncome").textContent = formatMoney(monthTotals.income);
  $("monthExpenses").textContent = formatMoney(monthTotals.expenses);

  $("currentPeriod").textContent =
    `Balance acumulado de todos los movimientos · ` +
    `${movements.length} registro(s)`;

  $("currentBalance").classList.toggle("negative", balance < 0);
  $("currentBalance").classList.toggle("positive", balance >= 0);
}

// =============================================
// HISTORIAL
// =============================================

function createCell(text, className = "") {
  const cell = document.createElement("td");

  cell.textContent = text;

  if (className) {
    cell.className = className;
  }

  return cell;
}

function createActionButton(label, className, handler) {
  const button = document.createElement("button");

  button.type = "button";
  button.textContent = label;
  button.className = `small-button ${className}`.trim();

  button.addEventListener("click", handler);

  return button;
}

function renderHistory() {
  const selectedMonth = $("filterMonth").value;
  const selectedType = $("filterType").value;

  const query = $("searchText").value
    .trim()
    .toLocaleLowerCase("es-MX");

  const filtered = movements
    .filter(record => {
      if (
        selectedMonth &&
        !record.date.startsWith(selectedMonth)
      ) {
        return false;
      }

      if (
        selectedType !== "todos" &&
        record.type !== selectedType
      ) {
        return false;
      }

      const searchable = [
        record.concept,
        record.category,
        record.paymentMethod
      ].join(" ").toLocaleLowerCase("es-MX");

      return searchable.includes(query);
    })
    .sort((a, b) =>
      b.date.localeCompare(a.date) ||
      b.createdAt.localeCompare(a.createdAt)
    );

  movementList.replaceChildren();

  filtered.forEach(record => {
    const row = document.createElement("tr");

    row.append(createCell(formatDate(record.date)));

    const description = record.concept || "(Sin concepto)";
    const typeLabel = record.type === "ingreso" ? "Ingreso" : "Gasto";

    row.append(createCell(`${typeLabel}: ${description}`));
    row.append(createCell(record.category));
    row.append(createCell(record.paymentMethod));

    const amountClass = record.type === "ingreso"
      ? "numeric amount-income"
      : "numeric amount-expense";

    const sign = record.type === "ingreso" ? "+" : "−";

    row.append(createCell(
      `${sign}${formatMoney(record.amountCents)}`,
      amountClass
    ));

    const actions = document.createElement("td");
    const actionGroup = document.createElement("div");

    actionGroup.className = "row-actions";

    actionGroup.append(
      createActionButton("Editar", "", () => {
        startEdit(record.id);
      })
    );

    actionGroup.append(
      createActionButton("Eliminar", "delete", async () => {
        await removeRecord(record.id);
      })
    );

    actions.append(actionGroup);
    row.append(actions);

    movementList.append(row);
  });

  emptyMessage.hidden = filtered.length > 0;

  emptyMessage.textContent = filtered.length
    ? ""
    : movements.length
      ? "No hay movimientos que coincidan con los filtros."
      : "Todavía no hay movimientos registrados.";

  $("historyCount").textContent =
    `${filtered.length} movimiento(s) mostrado(s) de ${movements.length}.`;
}

function renderAll() {
  renderSummary();
  renderHistory();
}

// =============================================
// FORMULARIO
// =============================================

function resetForm() {
  form.reset();

  movementIdInput.value = "";
  typeInput.value = "gasto";
  dateInput.value = localDateString();

  refreshCategoryOptions();

  saveButton.textContent = "Guardar movimiento";
  cancelEditButton.hidden = true;

  $("formTitle").textContent = "Registrar movimiento";
}

function startEdit(id) {
  const record = movements.find(item => item.id === id);

  if (!record) return;

  movementIdInput.value = record.id;
  typeInput.value = record.type;

  refreshCategoryOptions(record.category);

  amountInput.value = (record.amountCents / 100).toFixed(2);
  categoryInput.value = record.category;
  dateInput.value = record.date;
  conceptInput.value = record.concept;
  paymentInput.value = record.paymentMethod;

  saveButton.textContent = "Guardar cambios";
  cancelEditButton.hidden = false;

  $("formTitle").textContent = "Editar movimiento";

  setMessage(formMessage, "Edita los datos y guarda los cambios.");

  $("formTitle").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

// =============================================
// ELIMINAR MOVIMIENTO
// =============================================

async function removeRecord(id) {
  const record = movements.find(item => item.id === id);

  if (!record) return;

  const confirmed = window.confirm(
    `¿Eliminar este movimiento de ${formatMoney(record.amountCents)}?`
  );

  if (!confirmed) return;

  movements = movements.filter(item => item.id !== id);

  if (movementIdInput.value === id) {
    resetForm();
  }

  renderAll();

  const saved = await persistLocalData();

  setMessage(
    formMessage,
    saved
      ? "Movimiento eliminado y guardado localmente. Exporta el JSON para actualizar GitHub."
      : "Movimiento eliminado en esta sesión. Exporta el JSON para conservar el cambio.",
    "success"
  );
}

// =============================================
// GUARDAR MOVIMIENTO
// =============================================

form.addEventListener("submit", async event => {
  event.preventDefault();

  const rawAmount = Number(amountInput.value);
  const amountCents = Math.round(rawAmount * 100);

  if (
    !Number.isFinite(rawAmount) ||
    rawAmount <= 0 ||
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0
  ) {
    setMessage(
      formMessage,
      "Ingresa un importe válido mayor que cero.",
      "error"
    );
    return;
  }

  if (!isValidDate(dateInput.value)) {
    setMessage(
      formMessage,
      "Selecciona una fecha válida.",
      "error"
    );
    return;
  }

  const existingId = movementIdInput.value;

  const previous = movements.find(
    record => record.id === existingId
  );

  const record = {
    id: existingId || newId(),
    type: typeInput.value,
    amountCents,
    category: categoryInput.value,
    date: dateInput.value,
    concept: conceptInput.value.trim(),
    paymentMethod: paymentInput.value,
    createdAt: previous?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  if (!validateMovement(record)) {
    setMessage(
      formMessage,
      "Revisa los campos del movimiento.",
      "error"
    );
    return;
  }

  saveButton.disabled = true;

  try {
    if (existingId) {
      movements = movements.map(item =>
        item.id === existingId ? record : item
      );
    } else {
      movements.push(record);
    }

    renderAll();
    resetForm();

    const saved = await persistLocalData();

    setMessage(
      formMessage,
      saved
        ? "Movimiento guardado localmente. Recuerda exportar el JSON para actualizar GitHub."
        : "Movimiento registrado en esta sesión. Exporta el JSON para conservarlo.",
      "success"
    );

  } catch (error) {
    console.error(error);

    setMessage(
      formMessage,
      "Ocurrió un problema al procesar el movimiento.",
      "error"
    );

  } finally {
    saveButton.disabled = false;
  }
});

// =============================================
// EVENTOS Y FILTROS
// =============================================

typeInput.addEventListener("change", () => {
  refreshCategoryOptions();
});

cancelEditButton.addEventListener("click", () => {
  resetForm();
  setMessage(formMessage, "Edición cancelada.");
});

$("filterMonth").addEventListener("change", renderHistory);
$("filterType").addEventListener("change", renderHistory);
$("searchText").addEventListener("input", renderHistory);

// =============================================
// EXPORTAR JSON
// =============================================

$("exportButton").addEventListener("click", () => {
  try {
    const backup = {
      app: "Mi Balance",
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      currency: "MXN",
      movements: movements
    };

    const blob = new Blob(
      [JSON.stringify(backup, null, 2)],
      {
        type: "application/json;charset=utf-8"
      }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;

    link.download =
      `movements-${localDateString()}.json`;

    document.body.append(link);
    link.click();
    link.remove();

    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);

    setMessage(
      backupMessage,
      `Respaldo preparado correctamente: ${movements.length} movimiento(s). Sube este archivo a GitHub con el nombre movements.json.`,
      "success"
    );

  } catch (error) {
    console.error(error);

    setMessage(
      backupMessage,
      "No se pudo exportar el respaldo.",
      "error"
    );
  }
});

// =============================================
// IMPORTAR JSON
// =============================================

$("importFile").addEventListener("change", async event => {
  const file = event.target.files?.[0];

  if (!file) return;

  try {
    if (file.size > 20 * 1024 * 1024) {
      throw new Error("El archivo supera el límite de 20 MB.");
    }

    const text = await file.text();
    const backup = JSON.parse(text);

    const records = validateBackup(backup);

    const confirmed = window.confirm(
      `El archivo contiene ${records.length} movimientos. ` +
      "La restauración reemplazará TODOS los movimientos actuales. " +
      "¿Deseas continuar?"
    );

    if (!confirmed) {
      setMessage(backupMessage, "Restauración cancelada.");
      return;
    }

    movements = records.map(record => ({ ...record }));

    renderAll();
    resetForm();

    const saved = await persistLocalData();

    setMessage(
      backupMessage,
      saved
        ? `Respaldo restaurado: ${movements.length} movimientos. También se guardó una copia local.`
        : `Respaldo cargado: ${movements.length} movimientos. Exporta el JSON para conservarlo y actualizar GitHub.`,
      "success"
    );

    updateDataSource("Datos importados · pendientes de publicar");

  } catch (error) {
    console.error(error);

    setMessage(
      backupMessage,
      error instanceof SyntaxError
        ? "El archivo no contiene JSON válido."
        : error.message || "No se pudo restaurar el respaldo.",
      "error"
    );

  } finally {
    event.target.value = "";
  }
});

// =============================================
// INICIALIZACIÓN
// =============================================

async function init() {
  dateInput.value = localDateString();
  $("filterMonth").value = currentMonthString();

  refreshCategoryOptions();

  // Las funciones de registro, importación y exportación
  // permanecen habilitadas independientemente de IndexedDB.

  saveButton.disabled = false;
  $("exportButton").disabled = false;
  $("importFile").disabled = false;

  // Intentar abrir almacenamiento local sin bloquear la aplicación.

  try {
    db = await openDatabase();
    console.info("Almacenamiento local disponible.");
  } catch (error) {
    db = null;
    console.warn(
      "Mi Balance continuará sin almacenamiento local:",
      error
    );
  }

  // Intentar cargar primero el archivo maestro de GitHub.

  try {
    const remote = await loadRemoteData();

    const remoteRecords = remote.records;

    // Si existe una copia local diferente, preguntar antes
    // de reemplazarla para proteger cambios todavía no exportados.

    if (db) {
      try {
        const localRecords = await getAllMovements();

        if (
          localRecords.length > 0 &&
          recordsAreDifferent(localRecords, remoteRecords)
        ) {
          const useLocal = window.confirm(
            "Existe una copia local diferente del archivo publicado en GitHub.\n\n" +
            `GitHub: ${remoteRecords.length} movimientos.\n` +
            `Este dispositivo: ${localRecords.length} movimientos.\n\n` +
            "¿Deseas continuar con la copia local?\n\n" +
            "Aceptar: conservar copia local.\n" +
            "Cancelar: utilizar la versión publicada en GitHub."
          );

          if (useLocal) {
            movements = localRecords;
            updateDataSource("Copia local · pendiente de revisar");

            setMessage(
              formMessage,
              "Se conservó la copia local. Exporta el JSON para actualizar GitHub.",
              "success"
            );
          } else {
            movements = remoteRecords;
            await persistLocalData();
            updateDataSource("Datos cargados desde GitHub");
          }

        } else {
          movements = remoteRecords;
          await persistLocalData();
          updateDataSource("Datos cargados desde GitHub");
        }

      } catch (localError) {
        movements = remoteRecords;
        updateDataSource("Datos cargados desde GitHub");

        console.warn("No se pudo consultar la copia local:", localError);
      }

    } else {
      movements = remoteRecords;
      updateDataSource("Datos de GitHub · sesión actual");
    }

  } catch (remoteError) {
    console.error("No se pudo cargar movements.json:", remoteError);

    // Si falla GitHub, intentar recuperar la copia local.

    if (db) {
      try {
        movements = await getAllMovements();

        updateDataSource("Copia local · sin conexión");

        setMessage(
          formMessage,
          "No se pudo consultar GitHub. Se recuperó la copia local. Exporta tus cambios cuando termines.",
          "error"
        );

      } catch (localError) {
        movements = [];

        updateDataSource("Sin datos · modo de sesión");

        setMessage(
          formMessage,
          "No se pudo cargar el archivo de GitHub ni recuperar una copia local. Puedes importar un JSON o trabajar en esta sesión.",
          "error"
        );
      }

    } else {
      movements = [];

      updateDataSource("Sin almacenamiento local");

      setMessage(
        formMessage,
        "No se pudo cargar movements.json. Revisa tu conexión y la publicación en GitHub. También puedes importar un respaldo.",
        "error"
      );
    }
  }

  renderAll();

  // Activar Service Worker cuando se utiliza HTTPS.

  if (
    "serviceWorker" in navigator &&
    location.protocol === "https:"
  ) {
    navigator.serviceWorker.register("./sw.js")
      .catch(error => {
        console.warn(
          "No se activó la caché offline:",
          error
        );
      });
  }

  console.info(
    `Mi Balance iniciado. Movimientos: ${movements.length}. Origen: ${dataSource}.`
  );
}

init();
