/* Remember a named map filter in this browser. Query results and positions stay separate. */
(() => {
  "use strict";
  const A = window.Roam;
  const key = "map-filter-favorites-v1";
  const storageKey = "roam." + key;

  function read() {
    const rows = A.read(key, []);
    return Array.isArray(rows) ? rows.filter((row) =>
      /^[a-f0-9-]{36}$/.test(row?.id) && typeof row.name === "string" &&
      row.name.length <= 30 && typeof row.params === "string" && row.params.length <= 1600) : [];
  }

  function mount(root, { snapshot, apply }) {
    root.innerHTML = `<summary>常用筛选</summary><div class="map-favorite-filter-body">
      <form><input type="text" placeholder="给当前筛选起个名字" aria-label="筛选名称" maxlength="30" required>
        <button type="submit">固定当前筛选</button></form>
      <ul aria-label="已固定的筛选"></ul><p role="status"></p>
    </div>`;
    const form = root.querySelector("form"), input = form.querySelector("input"),
      list = root.querySelector("ul"), status = root.querySelector("[role=status]");

    function draw() {
      list.innerHTML = read().map((row) => `<li>
        <button type="button" data-favorite-apply="${row.id}">${A.esc(row.name)}</button>
        <button type="button" data-favorite-remove="${row.id}" aria-label="取消固定${A.esc(row.name)}">×</button>
      </li>`).join("");
      list.hidden = !list.childElementCount;
    }

    function write(rows) {
      A.save(key, rows);
      const saved = JSON.stringify(rows) === JSON.stringify(read());
      if (saved) draw();
      else status.textContent = "无法保存筛选，请检查浏览器存储";
      return saved;
    }

    function submit(event) {
      event.preventDefault();
      const name = input.value.trim();
      if (!name || name.length > 30) return input.focus();
      const rows = read();
      const prior = rows.find((row) => row.name === name);
      const params = snapshot();
      const row = { id: prior?.id || crypto.randomUUID(), name, params };
      if (write([row, ...rows.filter((item) => item.id !== row.id)])) {
        input.value = "";
        status.textContent = prior ? `已更新${name}` : `已固定${name}`;
      }
    }

    function activate(event) {
      const button = event.target.closest("button");
      const { favoriteApply, favoriteRemove } = button?.dataset || {};
      const rows = read(), row = rows.find(({ id }) => id === (favoriteApply || favoriteRemove));
      if (!row) return;
      if (favoriteApply) {
        apply(new URLSearchParams(row.params));
        status.textContent = `已应用${row.name}`;
      } else if (write(rows.filter(({ id }) => id !== row.id))) {
        status.textContent = `已取消固定${row.name}`;
        (list.querySelector("button") || input).focus({ preventScroll: true });
      }
    }

    function sync(event) { if (event.key === storageKey || event.key === null) draw(); }
    form.addEventListener("submit", submit);
    list.addEventListener("click", activate);
    window.addEventListener("storage", sync);
    draw();
    return () => window.removeEventListener("storage", sync);
  }

  window.RoamMapFilterFavorites = { mount };
})();
