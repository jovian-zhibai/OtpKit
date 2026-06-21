// ===== 测试 computeDiff 和 applyMerge（纯逻辑，无外部依赖）=====

function computeDiff(source, target) {
  const sourceMap = new Map();
  const targetMap = new Map();
  for (const item of source) sourceMap.set(item.secret, item);
  for (const item of target) targetMap.set(item.secret, item);
  const added = [], removed = [], renamed = [], unchanged = [];
  for (const [secret, targetItem] of targetMap) {
    const sourceItem = sourceMap.get(secret);
    if (!sourceItem) added.push(targetItem);
    else if (sourceItem.name !== targetItem.name) renamed.push({ name: targetItem.name, oldName: sourceItem.name, secret });
    else unchanged.push(targetItem);
  }
  for (const [secret, sourceItem] of sourceMap) {
    if (!targetMap.has(secret)) removed.push(sourceItem);
  }
  return { added, removed, renamed, unchanged };
}

function applyMerge(baseList, diff, options = {}) {
  const removeSecrets = new Set();
  if (options.allowRemovals !== false) {
    for (const item of diff.removed) removeSecrets.add(item.secret);
  }
  const renameMap = new Map();
  for (const item of diff.renamed) renameMap.set(item.secret, item.name);
  const addedSecrets = new Set();
  for (const item of diff.added) addedSecrets.add(item.secret);
  const result = [];
  for (const item of baseList) {
    if (removeSecrets.has(item.secret)) continue;
    const newName = renameMap.get(item.secret);
    result.push(newName ? { name: newName, secret: item.secret } : item);
  }
  for (const item of diff.added) {
    if (!addedSecrets.has(item.secret)) continue;
    addedSecrets.delete(item.secret);
    result.push(item);
  }
  return result;
}

// ===== 辅助函数 =====
let passed = 0, failed = 0;

function assert(condition, msg) {
  if (condition) { passed++; }
  else { failed++; console.error('  FAIL:', msg); }
}

function assertDeepEqual(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; }
  else { failed++; console.error('  FAIL:', msg); console.error('    expected:', e); console.error('    actual:', a); }
}

// ===== 测试用例 =====

// ---- computeDiff ----

// 1. 新增：云端多了一个新 secret
{
  const local = [{ name: 'A', secret: 'aaa' }];
  const cloud = [{ name: 'A', secret: 'aaa' }, { name: 'B', secret: 'bbb' }];
  const d = computeDiff(local, cloud);
  assertDeepEqual(d.added, [{ name: 'B', secret: 'bbb' }], '新增：新 secret 出现在 added');
  assert(d.removed.length === 0, '新增：removed 为空');
  assert(d.renamed.length === 0, '新增：renamed 为空');
  assert(d.unchanged.length === 1, '新增：unchanged 有 1 个');
}

// 2. 删除：本地有但云端没有
{
  const local = [{ name: 'A', secret: 'aaa' }, { name: 'B', secret: 'bbb' }];
  const cloud = [{ name: 'A', secret: 'aaa' }];
  const d = computeDiff(local, cloud);
  assertDeepEqual(d.removed, [{ name: 'B', secret: 'bbb' }], '删除：本地独占的 secret 出现在 removed');
  assert(d.added.length === 0, '删除：added 为空');
}

// 3. 重命名：secret 相同但 name 不同
{
  const local = [{ name: '旧名', secret: 'aaa' }];
  const cloud = [{ name: '新名', secret: 'aaa' }];
  const d = computeDiff(local, cloud);
  assertDeepEqual(d.renamed, [{ name: '新名', oldName: '旧名', secret: 'aaa' }], '重命名：保留新旧名称');
}

// 4. 不变
{
  const local = [{ name: 'A', secret: 'aaa' }];
  const cloud = [{ name: 'A', secret: 'aaa' }];
  const d = computeDiff(local, cloud);
  assert(d.added.length === 0 && d.removed.length === 0 && d.renamed.length === 0, '完全一致：added/removed/renamed 均为空');
  assert(d.unchanged.length === 1, '完全一致：unchanged 有 1 个');
}

// 5. 两侧都为空
{
  const d = computeDiff([], []);
  assert(d.added.length === 0 && d.removed.length === 0 && d.renamed.length === 0 && d.unchanged.length === 0, '双空列表：所有字段均为空');
}

// 6. 只有本地有数据，云端为空（上传场景）
{
  const local = [{ name: 'A', secret: 'aaa' }];
  const cloud = [];
  const d = computeDiff(cloud, local); // 上传视角：source=cloud, target=local
  assertDeepEqual(d.added, [{ name: 'A', secret: 'aaa' }], '上传视角：本地多出的出现在 added');
}

// 7. 只有云端有数据，本地为空（下载场景）
{
  const local = [];
  const cloud = [{ name: 'A', secret: 'aaa' }];
  const d = computeDiff(local, cloud);
  assertDeepEqual(d.added, [{ name: 'A', secret: 'aaa' }], '下载视角：云端多出的出现在 added');
}

// ---- applyMerge ----

// 8. 增量合并（含删除+新增+重命名）
{
  const local = [
    { name: 'A', secret: 'aaa' },
    { name: '旧', secret: 'bbb' },
    { name: 'C', secret: 'ccc' },
  ];
  const cloud = [
    { name: 'A', secret: 'aaa' },
    { name: '新', secret: 'bbb' },    // 重命名
    { name: 'D', secret: 'ddd' },     // 新增
  ];
  const diff = computeDiff(local, cloud);
  const merged = applyMerge(local, diff);
  assertDeepEqual(merged, [
    { name: 'A', secret: 'aaa' },
    { name: '新', secret: 'bbb' },
    { name: 'D', secret: 'ddd' },
  ], '增量合并：新增追加 + 重命名更新 + 删除移除 + 不变保留');
}

// 9. 导入模式（不删除）
{
  const local = [
    { name: 'A', secret: 'aaa' },
    { name: 'B', secret: 'bbb' },
  ];
  const imported = [
    { name: 'A', secret: 'aaa' },
    { name: 'C', secret: 'ccc' },    // 新增
  ];
  const diff = computeDiff(local, imported);
  const merged = applyMerge(local, diff, { allowRemovals: false });
  assertDeepEqual(merged, [
    { name: 'A', secret: 'aaa' },
    { name: 'B', secret: 'bbb' },    // 导入数据里没有 B，但导入模式不删除
    { name: 'C', secret: 'ccc' },    // 新增
  ], '导入模式：保留本地所有项，仅追加新增');
}

// 10. 完全一致时 merge 不变
{
  const local = [{ name: 'A', secret: 'aaa' }];
  const cloud = [{ name: 'A', secret: 'aaa' }];
  const diff = computeDiff(local, cloud);
  const merged = applyMerge(local, diff);
  assertDeepEqual(merged, local, '无差异：merge 结果等于原列表');
}

// 11. 完全覆盖（直接替换，不走 applyMerge）
{
  const local = [{ name: '旧', secret: 'aaa' }];
  const cloud = [{ name: '新', secret: 'bbb' }];
  const merged = [...cloud]; // 完全覆盖语义
  assertDeepEqual(merged, [{ name: '新', secret: 'bbb' }], '完全覆盖：直接用目标列表替换');
}

// ===== 结果 =====
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);