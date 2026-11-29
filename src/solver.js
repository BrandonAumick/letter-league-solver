export const LETTER_POINTS = {
  a: 1, b: 3, c: 3, d: 2, e: 1, f: 4, g: 2, h: 4, i: 1, j: 8, k: 5,
  l: 2, m: 3, n: 1, o: 1, p: 3, q: 10, r: 1, s: 1, t: 1, u: 1, v: 4,
  w: 4, x: 8, y: 4, z: 10, "?": 0,
};

const premiums = new Map();
const putPremium = (type, row, columns) => {
  for (const column of columns) premiums.set(`${column - 13},${row - 9}`, type);
};
const putMirroredRows = (type, row, columns) => {
  putPremium(type, row, columns);
  if (row !== 9) putPremium(type, 18 - row, columns);
};

// Discord Letter League's fixed opening board: 27 columns by 19 rows.
// Coordinates are anchored at the center star; squares outside this map are plain.
putMirroredRows("2l", 0, [3, 6, 8, 11, 15, 18, 20, 23]);
putMirroredRows("2l", 1, [1, 13, 25]);
putMirroredRows("2w", 1, [5, 9, 17, 21]);
putMirroredRows("2l", 2, [4, 10, 16, 22]);
putMirroredRows("3l", 2, [6, 8, 18, 20]);
putMirroredRows("2l", 3, [0, 2, 12, 14, 24, 26]);
putMirroredRows("2w", 3, [1, 13, 25]);
putMirroredRows("3w", 3, [7, 19]);
putMirroredRows("2l", 4, [4, 10, 16, 22]);
putMirroredRows("3l", 4, [6, 8, 18, 20]);
putMirroredRows("2l", 5, [1, 13, 25]);
putMirroredRows("2w", 5, [5, 9, 17, 21]);
putMirroredRows("2l", 6, [3, 6, 8, 11, 15, 18, 20, 23]);
putMirroredRows("2w", 7, [4, 10, 16, 22]);
putMirroredRows("2l", 8, [7, 19]);
putMirroredRows("3l", 8, [0, 2, 12, 14, 24, 26]);
putPremium("2w", 9, [3, 7, 11, 15, 19, 23]);

export function premiumAt(x, y, customPremiums = {}) {
  const key = `${x},${y}`;
  if (Object.hasOwn(customPremiums, key)) return customPremiums[key] || "";
  return premiums.get(key) || "";
}

const keyOf = (x, y) => `${x},${y}`;
const charValue = (letter) => LETTER_POINTS[letter] ?? 0;
const multValue = (premium) => Number(premium?.[0]) || 1;
const bonusPriority = { "": 0, "2w": 1, "3w": 2, "2l": 3, "3l": 4 };
const strongerBonus = (current, next) => (bonusPriority[next] || 0) > (bonusPriority[current] || 0) ? next : current;

function asBoardMap(board) {
  if (board instanceof Map) return board;
  return new Map(Object.entries(board || {}));
}

export function parseRack(raw) {
  return [...String(raw || "").toLowerCase().replace(/[^a-z?]/g, "")].slice(0, 7);
}

function buildTrie(words) {
  const root = { next: Object.create(null), terminal: false };
  for (const word of words) {
    let node = root;
    for (const char of word) node = node.next[char] ||= { next: Object.create(null), terminal: false };
    node.terminal = true;
  }
  return root;
}

function checkCross(board, x, y, direction, letter, wordSet) {
  const [dx, dy] = direction === "across" ? [0, 1] : [1, 0];
  let prefix = "";
  let suffix = "";
  for (let i = 1; i < 16; i += 1) {
    const tile = board.get(keyOf(x - dx * i, y - dy * i));
    if (!tile) break;
    prefix = tile.letter + prefix;
  }
  for (let i = 1; i < 16; i += 1) {
    const tile = board.get(keyOf(x + dx * i, y + dy * i));
    if (!tile) break;
    suffix += tile.letter;
  }
  const word = prefix + letter + suffix;
  return word.length === 1 || wordSet.has(word);
}

function formedWords(board, move) {
  const cells = [];
  for (let index = 0; index < move.word.length; index += 1) {
    const x = move.x + move.dx * index;
    const y = move.y + move.dy * index;
    cells.push({ x, y, tile: board.get(keyOf(x, y)), newTile: move.newByCoord.get(keyOf(x, y)) });
  }
  const words = [{ cells }];
  for (const tile of move.newTiles) {
    const cross = [];
    const [dx, dy] = move.direction === "across" ? [0, 1] : [1, 0];
    for (let i = 1; i < 16; i += 1) {
      const existing = board.get(keyOf(tile.x - dx * i, tile.y - dy * i));
      if (!existing) break;
      cross.unshift({ x: tile.x - dx * i, y: tile.y - dy * i, tile: existing });
    }
    cross.push({ x: tile.x, y: tile.y, newTile: tile });
    for (let i = 1; i < 16; i += 1) {
      const existing = board.get(keyOf(tile.x + dx * i, tile.y + dy * i));
      if (!existing) break;
      cross.push({ x: tile.x + dx * i, y: tile.y + dy * i, tile: existing });
    }
    if (cross.length > 1) words.push({ cells: cross });
  }
  return words;
}

function allTilesBonus(move) {
  if (move.newTiles.length !== 7) return 0;
  const { dx, dy } = move;
  const tiles = [...move.newTiles].sort((a, b) => (a.x * dx + a.y * dy) - (b.x * dx + b.y * dy));
  for (let index = 1; index < tiles.length; index += 1) {
    if (tiles[index].x - tiles[index - 1].x !== dx || tiles[index].y - tiles[index - 1].y !== dy) return 0;
  }
  return tiles.some((tile) => tile.blank) ? 10 : 50;
}

function scoreMove(board, move, mode, customPremiums) {
  const words = formedWords(board, move);
  let score = 0;
  const wildMultipliers = new Map();
  const tileBonuses = new Map();
  const wordScores = [];
  for (const formed of words) {
    let subtotal = 0;
    let wordMultiplier = 1;
    let wordBonus = "";
    for (const cell of formed.cells) {
      if (cell.newTile) {
        const premium = premiumAt(cell.x, cell.y, customPremiums);
        const letterMultiplier = premium.endsWith("l") ? multValue(premium) : 1;
        const value = cell.newTile.blank ? 0 : charValue(cell.newTile.letter) * letterMultiplier;
        subtotal += value;
        if (premium.endsWith("w")) {
          wordMultiplier *= multValue(premium);
          wordBonus = strongerBonus(wordBonus, premium);
        }
      } else {
        subtotal += mode === "wild" ? cell.tile.value : charValue(cell.tile.letter);
      }
    }
    const wordScore = subtotal * wordMultiplier;
    score += wordScore;
    wordScores.push({ word: formed.cells.map((cell) => (cell.newTile || cell.tile).letter).join(""), score: wordScore });
    for (const cell of formed.cells) {
      const key = keyOf(cell.x, cell.y);
      const originalBonus = cell.newTile
        ? premiumAt(cell.x, cell.y, customPremiums)
        : (Object.hasOwn(cell.tile, "bonus") ? cell.tile.bonus : premiumAt(cell.x, cell.y, customPremiums));
      tileBonuses.set(key, strongerBonus(tileBonuses.get(key), strongerBonus(originalBonus, wordBonus)));
      if (mode === "wild") {
        wildMultipliers.set(key, (wildMultipliers.get(key) || 1) * wordMultiplier);
      }
    }
  }
  const allTilesBonusValue = allTilesBonus(move);
  score += allTilesBonusValue;
  const newTiles = move.newTiles.map((tile) => {
    const premium = premiumAt(tile.x, tile.y, customPremiums);
    const letterMultiplier = premium.endsWith("l") ? multValue(premium) : 1;
    const value = tile.blank ? 0 : charValue(tile.letter) * letterMultiplier * (mode === "wild" ? (wildMultipliers.get(keyOf(tile.x, tile.y)) || 1) : 1);
    return { ...tile, value, bonus: tileBonuses.get(keyOf(tile.x, tile.y)) || "" };
  });
  const updatedTiles = [...new Map(words.flatMap((formed) => formed.cells).map((cell) => {
    const tile = cell.newTile || cell.tile;
    const key = keyOf(cell.x, cell.y);
    const premium = cell.newTile ? premiumAt(cell.x, cell.y, customPremiums) : "";
    const baseValue = cell.newTile
      ? (cell.newTile.blank ? 0 : charValue(cell.newTile.letter) * (mode === "wild" && premium.endsWith("l") ? multValue(premium) : 1))
      : cell.tile.value;
    const value = mode === "wild" ? baseValue * (wildMultipliers.get(key) || 1) : baseValue;
    const squarePremium = premiumAt(cell.x, cell.y, customPremiums);
    return [key, {
      ...tile,
      x: cell.x,
      y: cell.y,
      letter: tile.letter,
      blank: Boolean(tile.blank),
      value,
      bonus: tileBonuses.get(key) || "",
      wordBonusUsed: squarePremium.endsWith("w") ? true : tile.wordBonusUsed,
      ...(cell.newTile ? {
        letterMultiplierApplied: mode === "wild" && squarePremium.endsWith("l") ? multValue(squarePremium) : 1,
        appliedWordMultiplier: mode === "wild" ? (wildMultipliers.get(key) || 1) : 1,
      } : {}),
    }];
  }))].map(([, tile]) => tile);
  const secondaryWords = [...new Set(words.slice(1).map((formed) => formed.cells.map((cell) => (cell.newTile || cell.tile).letter).join("")))];
  return { score, newTiles, updatedTiles, secondaryWords, wordScores, allTilesBonus: allTilesBonusValue };
}

function rackCounts(rack) {
  const counts = Object.create(null);
  let blanks = 0;
  for (const char of rack) {
    if (char === "?") blanks += 1;
    else counts[char] = (counts[char] || 0) + 1;
  }
  return { counts, blanks };
}

function copyResult(board, rawMove, mode, customPremiums) {
  const details = scoreMove(board, rawMove, mode, customPremiums);
  return { ...rawMove, score: Math.round(details.score), newTiles: details.newTiles, updatedTiles: details.updatedTiles, secondaryWords: details.secondaryWords, wordScores: details.wordScores, allTilesBonus: details.allTilesBonus };
}

function getBounds(board) {
  const points = [...board.keys()].map((key) => key.split(",").map(Number));
  if (!points.length) return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  return {
    minX: Math.min(...points.map(([x]) => x)), maxX: Math.max(...points.map(([x]) => x)),
    minY: Math.min(...points.map(([, y]) => y)), maxY: Math.max(...points.map(([, y]) => y)),
  };
}

function isBetter(a, b) {
  return !b || a.score > b.score || (a.score === b.score && a.newTiles.filter((tile) => tile.blank).length < b.newTiles.filter((tile) => tile.blank).length);
}

export function findBestMoves({ board: rawBoard, rack: rawRack, words, mode = "classic", customPremiums = {}, limit = 12 }) {
  const board = asBoardMap(rawBoard);
  const rack = parseRack(rawRack);
  if (!rack.length || !words?.length) return { moves: [], checked: words?.length || 0, valid: 0 };
  const trie = buildTrie(words);
  const wordSet = new Set(words);
  const rackInitial = rackCounts(rack);
  const best = new Map();
  let valid = 0;

  const keep = (raw) => {
    if (raw.newTiles.length < 1 || raw.word.length < 2) return;
    const move = copyResult(board, raw, mode, customPremiums);
    const key = `${move.direction}:${move.x},${move.y}:${move.word}`;
    const previous = best.get(key);
    if (isBetter(move, previous)) best.set(key, move);
  };

  if (!board.size) {
    for (const word of words) {
      if (word.length < 2 || word.length > 15) continue;
      const { counts, blanks: blankCount } = rackCounts(rack);
      const newTiles = [];
      let blanks = blankCount;
      let fits = true;
      for (let index = 0; index < word.length; index += 1) {
        const letter = word[index];
        const x = index - Math.floor(word.length / 2);
        if (counts[letter]) counts[letter] -= 1;
        else if (blanks > 0) { blanks -= 1; newTiles.push({ x, y: 0, letter, blank: true }); continue; }
        else { fits = false; break; }
        newTiles.push({ x, y: 0, letter, blank: false });
      }
      if (fits) keep({ word, direction: "across", x: -Math.floor(word.length / 2), y: 0, dx: 1, dy: 0, newTiles, newByCoord: new Map(newTiles.map((tile) => [keyOf(tile.x, tile.y), tile])) });
    }
    valid = best.size;
  } else {
    const { minX, maxX, minY, maxY } = getBounds(board);
    const starts = new Set();
    for (const direction of ["across", "down"]) {
      const lanes = new Set();
      for (const key of board.keys()) {
        const [x, y] = key.split(",").map(Number);
        const lane = direction === "across" ? y : x;
        lanes.add(lane - 1); lanes.add(lane); lanes.add(lane + 1);
      }
      for (const lane of lanes) {
        const minMain = direction === "across" ? minX : minY;
        const maxMain = direction === "across" ? maxX : maxY;
        for (let start = minMain - 7; start <= maxMain; start += 1) {
          const x = direction === "across" ? start : lane;
          const y = direction === "across" ? lane : start;
          const dx = direction === "across" ? 1 : 0;
          const dy = direction === "down" ? 1 : 0;
          if (board.has(keyOf(x - dx, y - dy))) continue;
          starts.add(`${direction}:${x},${y}`);
        }
      }
    }

    for (const encoded of starts) {
      const [direction, coords] = encoded.split(":");
      const [startX, startY] = coords.split(",").map(Number);
      const dx = direction === "across" ? 1 : 0;
      const dy = direction === "down" ? 1 : 0;
      const counts = { ...rackInitial.counts };
      const placed = [];
      const newByCoord = new Map();

      const walk = (index, node, blanks, connected) => {
        if (index > 0 && node.terminal && placed.length && connected) {
          const nextX = startX + dx * index;
          const nextY = startY + dy * index;
          if (!board.has(keyOf(nextX, nextY))) {
            const word = Array.from({ length: index }, (_, i) => {
              const x = startX + dx * i; const y = startY + dy * i;
              return (board.get(keyOf(x, y)) || newByCoord.get(keyOf(x, y)))?.letter || "";
            }).join("");
            keep({ word, direction, x: startX, y: startY, dx, dy, newTiles: [...placed], newByCoord: new Map(newByCoord) });
          }
        }
        if (index >= 15) return;
        const x = startX + dx * index;
        const y = startY + dy * index;
        const key = keyOf(x, y);
        const existing = board.get(key);
        if (existing) {
          const next = node.next[existing.letter];
          if (next) walk(index + 1, next, blanks, true);
          return;
        }
        if (placed.length >= rack.length) return;
        for (const letter of Object.keys(node.next)) {
          let blank = false;
          if (counts[letter] > 0) counts[letter] -= 1;
          else if (blanks > 0) blank = true;
          else continue;
          if (checkCross(board, x, y, direction, letter, wordSet)) {
            const tile = { x, y, letter, blank };
            placed.push(tile); newByCoord.set(key, tile);
            const adjacent = direction === "across"
              ? board.has(keyOf(x, y - 1)) || board.has(keyOf(x, y + 1))
              : board.has(keyOf(x - 1, y)) || board.has(keyOf(x + 1, y));
            walk(index + 1, node.next[letter], blank ? blanks - 1 : blanks, connected || adjacent);
            placed.pop(); newByCoord.delete(key);
          }
          if (!blank) counts[letter] += 1;
        }
      };
      walk(0, trie, rackInitial.blanks, false);
    }
    valid = best.size;
  }

  const moves = [...best.values()].sort((a, b) => b.score - a.score || b.word.length - a.word.length || a.word.localeCompare(b.word)).slice(0, limit);
  return { moves, checked: words.length, valid };
}

export const coordLabel = (x, y) => `R${y >= 0 ? "+" : ""}${y} · C${x >= 0 ? "+" : ""}${x}`;
export const tileKey = keyOf;
