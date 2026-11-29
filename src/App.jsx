import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { coordLabel, findBestMoves, LETTER_POINTS, parseRack, premiumAt, tileKey } from "./solver.js";

const STORE_KEY = "letter-league-move-finder-v1";
const IS_DEV = import.meta.env.DEV;
const safeRead = () => {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch { return {}; }
};

function getExtent(board, customPremiums) {
  const entries = Object.keys(board).map((key) => key.split(",").map(Number));
  const overrides = Object.keys(customPremiums).map((key) => key.split(",").map(Number));
  const coordinates = [...entries, ...overrides];
  const minX = coordinates.length ? Math.min(-13, ...entries.map(([x]) => x - 7), ...overrides.map(([x]) => x)) : -13;
  const maxX = coordinates.length ? Math.max(13, ...entries.map(([x]) => x + 7), ...overrides.map(([x]) => x)) : 13;
  const minY = coordinates.length ? Math.min(-9, ...entries.map(([, y]) => y - 7), ...overrides.map(([, y]) => y)) : -9;
  const maxY = coordinates.length ? Math.max(9, ...entries.map(([, y]) => y + 7), ...overrides.map(([, y]) => y)) : 9;
  return { minX, maxX, minY, maxY };
}

function TileValues() {
  const letters = Object.entries(LETTER_POINTS).filter(([letter]) => letter !== "?");
  return (
    <div className="value-grid">
      {letters.map(([letter, value]) => (
        <div className="value-item" key={letter}>{letter.toUpperCase()}<small>{value}</small></div>
      ))}
      <div className="value-item blank-value">?<small>0</small></div>
    </div>
  );
}

const bonusPriority = { "": 0, "2w": 1, "3w": 2, "2l": 3, "3l": 4 };
const strongerBonus = (current, next) => (bonusPriority[next] || 0) > (bonusPriority[current] || 0) ? next : current;

function inferBoardBonuses(board, customPremiums) {
  const inferred = {};
  for (const key of Object.keys(board)) {
    const [x, y] = key.split(",").map(Number);
    let bonus = premiumAt(x, y, customPremiums);
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      let wordBonus = "";
      let wordLength = 1;
      for (const sign of [-1, 1]) {
        for (let distance = 1; ; distance += 1) {
          const wordX = x + dx * distance * sign;
          const wordY = y + dy * distance * sign;
          if (!board[tileKey(wordX, wordY)]) break;
          wordLength += 1;
          const squareBonus = premiumAt(wordX, wordY, customPremiums);
          if (squareBonus.endsWith("w")) wordBonus = strongerBonus(wordBonus, squareBonus);
        }
      }
      if (wordLength > 1) bonus = strongerBonus(bonus, wordBonus);
    }
    inferred[key] = Object.hasOwn(board[key], "bonus") ? board[key].bonus : bonus;
  }
  return inferred;
}

function tileMultipliers(board, key, customPremiums) {
  const [x, y] = key.split(",").map(Number);
  const wordSquares = new Map();
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const line = [key];
    for (let distance = 1; board[tileKey(x - dx * distance, y - dy * distance)]; distance += 1) {
      line.unshift(tileKey(x - dx * distance, y - dy * distance));
    }
    for (let distance = 1; board[tileKey(x + dx * distance, y + dy * distance)]; distance += 1) {
      line.push(tileKey(x + dx * distance, y + dy * distance));
    }
    if (line.length < 2) continue;
    for (const cellKey of line) {
      const premium = premiumAt(...cellKey.split(",").map(Number), customPremiums);
      if (premium.endsWith("w")) wordSquares.set(cellKey, Number(premium[0]) || 1);
    }
  }
  const premium = premiumAt(x, y, customPremiums);
  const letterMultiplier = premium.endsWith("l") ? Number(premium[0]) || 1 : 1;
  const wordMultiplier = [...wordSquares.values()].reduce((product, multiplier) => product * multiplier, 1);
  return { letterMultiplier, wordMultiplier, total: letterMultiplier * wordMultiplier };
}

function recalculateBoardValues(board, customPremiums, mode) {
  if (mode !== "wild") return board;
  return Object.fromEntries(Object.entries(board).map(([key, tile]) => {
    const { letterMultiplier, wordMultiplier } = tileMultipliers(board, key, customPremiums);
    const baseValue = typeof tile.baseValueOverride === "number" ? tile.baseValueOverride : LETTER_POINTS[tile.letter] || 0;
    return [key, {
      ...tile,
      value: tile.blank ? 0 : baseValue * letterMultiplier * wordMultiplier,
      letterMultiplierApplied: letterMultiplier,
      appliedWordMultiplier: wordMultiplier,
    }];
  }));
}

function addManualTile(board, key, tile, customPremiums, mode) {
  return recalculateBoardValues({ ...board, [key]: tile }, customPremiums, mode);
}

function BoardCell({ x, y, tile, tileBonus, mode, customPremiums, selected, recommended, multiplierEdit, onClick }) {
  const premium = premiumAt(x, y, customPremiums);
  const customPremium = Object.hasOwn(customPremiums, tileKey(x, y));
  const baseValue = tile ? (tile.blank ? 0 : LETTER_POINTS[tile.letter] || 0) : 0;
  const classes = [
    "board-cell",
    premium ? `premium-${premium}` : "",
    tile ? "occupied" : "",
    tile ? `tile-bonus-${tileBonus || "none"}` : "",
    selected ? "selected" : "",
    recommended ? "recommended" : "",
    customPremium ? "custom-premium" : "",
    multiplierEdit ? "multiplier-edit-cell" : "",
    mode === "wild" && tile && tile.value > baseValue ? "wild-boost" : "",
    x === 0 && y === 0 ? "center-cell" : "",
  ].filter(Boolean).join(" ");
  const label = multiplierEdit
    ? `${premium ? `${premium[0]} ${premium[1] === "l" ? "letter" : "word"} multiplier` : "No multiplier"}${customPremium ? ", custom edit" : ""}. Row ${y}, column ${x}`
    : tile
    ? `${tile.letter.toUpperCase()}, ${mode === "wild" ? tile.value : baseValue} points${tileBonus ? `, ${tileBonus.toUpperCase()} bonus` : ""}, row ${y}, column ${x}`
    : `${premium ? `${premium[0]} ${premium[1] === "l" ? "letter" : "word"} multiplier. ` : ""}Row ${y}, column ${x}`;
  return (
    <button className={classes} role="gridcell" aria-label={label} aria-selected={selected} onClick={() => onClick(x, y)}>
      {tile ? <>{tileBonus && <span className="tile-bonus-label">{tileBonus.toUpperCase()}</span>}<span className="cell-letter">{tile.letter.toUpperCase()}</span><span className="cell-value">{mode === "wild" ? tile.value : baseValue}</span></> : premium ? <span className="premium">{premium.toUpperCase()}</span> : null}
    </button>
  );
}

function moveDescription(move) {
  const xs = move.newTiles.map((tile) => tile.x);
  const ys = move.newTiles.map((tile) => tile.y);
  const low = move.direction === "across" ? Math.min(...xs) : Math.min(...ys);
  const high = move.direction === "across" ? Math.max(...xs) : Math.max(...ys);
  const axis = move.direction === "across" ? "row" : "column";
  return `${move.direction} Â· ${axis} ${move.direction === "across" ? move.y : move.x} Â· ${low} to ${high} Â· ${move.newTiles.length} tile${move.newTiles.length === 1 ? "" : "s"}`;
}

export default function App() {
  const saved = useRef(safeRead()).current;
  const [board, setBoard] = useState(saved.board && typeof saved.board === "object" ? saved.board : {});
  const [customPremiums, setCustomPremiums] = useState({});
  const [layoutLoaded, setLayoutLoaded] = useState(false);
  const [layoutSourceLoaded, setLayoutSourceLoaded] = useState(false);
  const [layoutSaveState, setLayoutSaveState] = useState("loading");
  const [layoutNotice, setLayoutNotice] = useState("");
  const [rack, setRack] = useState(saved.rack || "");
  const [mode, setMode] = useState(saved.mode === "wild" ? "wild" : "classic");
  const [multiplierEdit, setMultiplierEdit] = useState(false);
  const [multiplierValue, setMultiplierValue] = useState("2l");
  const [mirrorMultiplierEdits, setMirrorMultiplierEdits] = useState(true);
  const [selected, setSelected] = useState(null);
  const [entryLetter, setEntryLetter] = useState("");
  const [entryBlank, setEntryBlank] = useState(false);
  const [entryValue, setEntryValue] = useState("0");
  const [entryBonus, setEntryBonus] = useState("");
  const [dictionary, setDictionary] = useState([]);
  const [dictionaryState, setDictionaryState] = useState("loading");
  const [dictionaryNotice, setDictionaryNotice] = useState("");
  const [removingWord, setRemovingWord] = useState("");
  const [wordToRemove, setWordToRemove] = useState("");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState(null);
  const [activeMove, setActiveMove] = useState(null);
  const [ascending, setAscending] = useState(false);
  const helpDialog = useRef(null);
  const boardRef = useRef(null);
  const boardPanRef = useRef(null);
  const suppressBoardClickRef = useRef(false);
  const [isPanningBoard, setIsPanningBoard] = useState(false);
  const rackLetters = useMemo(() => parseRack(rack), [rack]);
  const extent = useMemo(() => getExtent(board, customPremiums), [board, customPremiums]);
  const calculatedBoard = useMemo(() => recalculateBoardValues(board, customPremiums, mode), [board, customPremiums, mode]);
  const boardBonuses = useMemo(() => inferBoardBonuses(calculatedBoard, customPremiums), [calculatedBoard, customPremiums]);
  const selectedTile = selected ? calculatedBoard[selected] : null;
  const showMultiplierEditor = IS_DEV && multiplierEdit;

  useEffect(() => {
    let alive = true;
    fetch("/words.txt")
      .then((response) => {
        if (!response.ok) throw new Error("Dictionary file was not found");
        return response.text();
      })
      .then((text) => {
        const words = [...new Set(text.toLowerCase().split(/\s+/).filter((word) => /^[a-z]{2,15}$/.test(word)))];
        if (alive) { setDictionary(words); setDictionaryState("ready"); }
      })
      .catch(() => { if (alive) setDictionaryState("error"); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const localPremiums = IS_DEV && saved.customPremiums && typeof saved.customPremiums === "object" ? saved.customPremiums : {};
    fetch("/custom-premiums.json", { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load the shared multiplier layout.");
        return response.json();
      })
      .then((sharedPremiums) => {
        if (!alive) return;
        const migrateLocal = IS_DEV && Object.keys(sharedPremiums).length === 0 && Object.keys(localPremiums).length > 0;
        setCustomPremiums(migrateLocal ? localPremiums : sharedPremiums);
        setLayoutSourceLoaded(true);
        if (migrateLocal) setLayoutNotice("Loaded this browserâ€™s saved multiplier edits for sharing.");
        setLayoutLoaded(true);
      })
      .catch(() => {
        if (!alive) return;
        setCustomPremiums(localPremiums);
        setLayoutSaveState("local");
        setLayoutNotice("Could not load the shared layout file. Check that custom-premiums.json is available.");
        setLayoutLoaded(true);
      });
    return () => { alive = false; };
  }, [saved]);

  useEffect(() => {
    if (!layoutLoaded || (IS_DEV && !layoutSourceLoaded)) return;
    const localState = { board, rack, mode };
    if (IS_DEV) localState.customPremiums = customPremiums;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(localState)); } catch { /* private browsing can disable storage */ }
  }, [board, customPremiums, rack, mode, layoutLoaded]);

  useEffect(() => {
    if (!IS_DEV || !layoutLoaded || !layoutSourceLoaded) return;
    let active = true;
    setLayoutSaveState("saving");
    fetch("/api/custom-premiums", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ premiums: customPremiums }),
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not save the shared multiplier layout.");
        if (active) {
          setLayoutSaveState("saved");
          setLayoutNotice("");
        }
      })
      .catch(() => {
        if (active) {
          setLayoutSaveState("local");
          setLayoutNotice("Edits are saved in this browser. Run the Vite dev server to save them in the project for sharing.");
        }
      });
    return () => { active = false; };
  }, [customPremiums, layoutLoaded, layoutSourceLoaded]);

  useEffect(() => {
    if (!selected) {
      setEntryLetter(""); setEntryBlank(false); setEntryValue("0"); setEntryBonus("");
      return;
    }
    const tile = calculatedBoard[selected];
    setEntryLetter(tile?.letter?.toUpperCase() || "");
    setEntryBlank(Boolean(tile?.blank));
    setEntryValue(String(tile ? (mode === "wild" ? tile.value : tile.blank ? 0 : LETTER_POINTS[tile.letter]) : 0));
    const [x, y] = selected.split(",").map(Number);
    setEntryBonus(tile ? boardBonuses[selected] : premiumAt(x, y, customPremiums));
  }, [selected, calculatedBoard, mode, customPremiums, boardBonuses]);

  const clearSuggestions = useCallback(() => { setResult(null); setActiveMove(null); }, []);

  const chooseCell = useCallback((x, y) => {
    const key = tileKey(x, y);
    setSelected((current) => current === key ? null : key);
  }, []);

  const editMultiplier = useCallback((x, y) => {
    if (!IS_DEV || !layoutLoaded) return;
    const locations = new Set([tileKey(x, y)]);
    if (mirrorMultiplierEdits) {
      locations.add(tileKey(-x, y));
      locations.add(tileKey(x, -y));
      locations.add(tileKey(-x, -y));
    }
    const value = multiplierValue === "none" ? "" : multiplierValue;
    setCustomPremiums((current) => {
      const next = { ...current };
      for (const location of locations) next[location] = value;
      return next;
    });
    clearSuggestions();
  }, [layoutLoaded, mirrorMultiplierEdits, multiplierValue, clearSuggestions]);

  const toggleMultiplierEdit = () => {
    if (!IS_DEV) return;
    setMultiplierEdit((editing) => !editing);
    setSelected(null);
    clearSuggestions();
  };

  const resetCustomPremiums = () => {
    if (!IS_DEV || !layoutLoaded) return;
    setCustomPremiums({});
    clearSuggestions();
  };

  const updateEntryLetter = useCallback((value) => {
    const letter = value.toUpperCase().replace(/[^A-Z]/g, "").slice(-1);
    setEntryLetter(letter);
    if (!selected) return;
    const key = selected;
    if (!letter) {
      setBoard((current) => { const next = { ...current }; delete next[key]; return recalculateBoardValues(next, customPremiums, mode); });
    } else {
      const old = calculatedBoard[key];
      const blank = entryBlank;
      const sameLetter = old?.letter === letter.toLowerCase();
      const tile = {
        ...(sameLetter ? old : {}),
        letter: letter.toLowerCase(),
        blank,
        value: blank ? 0 : sameLetter ? old.value : LETTER_POINTS[letter.toLowerCase()],
      };
      setBoard((current) => addManualTile(current, key, tile, customPremiums, mode));
    }
    clearSuggestions();
  }, [calculatedBoard, customPremiums, entryBlank, mode, selected, clearSuggestions]);

  const updateEntryBlank = useCallback((nextBlank) => {
    setEntryBlank(nextBlank);
    if (!selected || !board[selected]) return;
    setBoard((current) => {
      const tile = current[selected];
      return recalculateBoardValues({ ...current, [selected]: { ...tile, blank: nextBlank } }, customPremiums, mode);
    });
    clearSuggestions();
  }, [board, customPremiums, mode, selected, clearSuggestions]);

  const removeSelected = useCallback(() => {
    if (!selected || !board[selected]) return;
    setBoard((current) => { const next = { ...current }; delete next[selected]; return recalculateBoardValues(next, customPremiums, mode); });
    clearSuggestions();
  }, [board, customPremiums, mode, selected, clearSuggestions]);

  const handleBoardKeyDown = useCallback((event) => {
    if (!selected || multiplierEdit || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return;
    if (/^[a-z]$/i.test(event.key)) {
      event.preventDefault();
      updateEntryLetter(event.key);
    } else if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      removeSelected();
    }
  }, [selected, multiplierEdit, updateEntryLetter, removeSelected]);

  const handleBoardPointerDown = (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    boardPanRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: event.currentTarget.scrollLeft,
      scrollTop: event.currentTarget.scrollTop,
      dragging: false,
    };
  };

  const handleBoardPointerMove = (event) => {
    const pan = boardPanRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - pan.startX;
    const deltaY = event.clientY - pan.startY;
    if (!pan.dragging && Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 5) return;
    if (!pan.dragging) {
      pan.dragging = true;
      suppressBoardClickRef.current = true;
      setIsPanningBoard(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    event.currentTarget.scrollLeft = pan.scrollLeft - deltaX;
    event.currentTarget.scrollTop = pan.scrollTop - deltaY;
  };

  const finishBoardPan = (event) => {
    const pan = boardPanRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    boardPanRef.current = null;
    setIsPanningBoard(false);
    if (pan.dragging) window.setTimeout(() => { suppressBoardClickRef.current = false; }, 0);
  };

  const suppressClickAfterBoardPan = (event) => {
    if (!suppressBoardClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressBoardClickRef.current = false;
  };

  const setTileValue = useCallback((value) => {
    if (!selected || !board[selected]) return;
    const numeric = Math.max(0, Math.min(99999, Number(value) || 0));
    const multiplier = tileMultipliers(calculatedBoard, selected, customPremiums).total || 1;
    setEntryValue(String(numeric));
    setBoard((current) => recalculateBoardValues({ ...current, [selected]: { ...current[selected], baseValueOverride: numeric / multiplier, value: numeric } }, customPremiums, mode));
    clearSuggestions();
  }, [board, calculatedBoard, customPremiums, mode, selected, clearSuggestions]);

  const setTileBonus = useCallback((bonus) => {
    setEntryBonus(bonus);
    if (!selected || !board[selected]) return;
    setBoard((current) => ({ ...current, [selected]: { ...current[selected], bonus } }));
    clearSuggestions();
  }, [board, selected, clearSuggestions]);

  const runSearch = useCallback(() => {
    if (dictionaryState !== "ready" || !rackLetters.length) return;
    setSearching(true);
    setActiveMove(null);
    window.setTimeout(() => {
      const found = findBestMoves({ board: calculatedBoard, rack: rackLetters, words: dictionary, mode, customPremiums });
      setResult(found);
      setSearching(false);
    }, 0);
  }, [calculatedBoard, customPremiums, dictionary, dictionaryState, mode, rackLetters]);

  const removeWord = async (rawWord) => {
    if (!IS_DEV) return;
    const word = String(rawWord || "").trim().toLowerCase();
    if (!/^[a-z]{2,15}$/.test(word)) {
      setDictionaryNotice("Enter a word with 2 to 15 letters.");
      return;
    }
    setRemovingWord(word);
    setDictionaryNotice("");
    try {
      const response = await fetch("/api/dictionary/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not remove that word.");
      setDictionary((current) => current.filter((entry) => entry !== word));
      setResult(null);
      setActiveMove(null);
      setWordToRemove((current) => current.trim().toLowerCase() === word ? "" : current);
      setDictionaryNotice(`${word.toUpperCase()} removed from the global list. Search again to refresh moves.`);
    } catch (error) {
      setDictionaryNotice(error instanceof TypeError ? "Word-list editing needs the Vite dev server. Run the app with npm run dev." : error.message || "Could not update the global word list.");
    } finally {
      setRemovingWord("");
    }
  };

  const applyMove = useCallback(() => {
    if (!activeMove) return;
    setBoard((current) => {
      const next = { ...current };
      for (const tile of activeMove.updatedTiles) {
        const key = tileKey(tile.x, tile.y);
        const bonus = current[key] && !Object.hasOwn(current[key], "bonus")
          ? strongerBonus(boardBonuses[key], tile.bonus)
          : tile.bonus;
        next[key] = { ...tile, bonus };
      }
      return next;
    });
    clearSuggestions();
    setSelected(null);
  }, [activeMove, boardBonuses, clearSuggestions]);

  const loadExample = () => {
    const example = {};
    for (const [x, letter] of [[-1, "c"], [0, "a"], [1, "t"]]) example[tileKey(x, 0)] = { letter, value: LETTER_POINTS[letter], blank: false };
    setBoard(example); setRack("aeirst?"); setSelected(null); clearSuggestions();
  };

  const changeMode = (nextMode) => { setMode(nextMode); clearSuggestions(); };
  const sortedMoves = useMemo(() => {
    if (!result) return [];
    return [...result.moves].sort((a, b) => ascending ? a.score - b.score : b.score - a.score);
  }, [result, ascending]);

  useEffect(() => {
    if (!activeMove || !boardRef.current) return;
    const first = activeMove.newTiles[0];
    const cell = boardRef.current.querySelector(`[data-cell="${tileKey(first.x, first.y)}"]`);
    cell?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  }, [activeMove]);

  const bounds = useMemo(() => extent, [extent]);
  const cellCount = (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
  const selectedCoordinates = selected ? selected.split(",").map(Number) : null;
  const recommendationSet = useMemo(() => new Set(activeMove?.newTiles.map((tile) => tileKey(tile.x, tile.y)) || []), [activeMove]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Letter League move finder home">
          <span className="brand-mark">L<span>+</span></span>
          <span className="brand-name">letter<span>league</span><small>MOVE FINDER</small></span>
        </a>
        <div className="topbar-right"><button className="icon-button" onClick={() => helpDialog.current?.showModal()} aria-label="Show help" title="How to use the move finder">?</button></div>
      </header>

      <main>
        <section className="intro-row">
          {/* <div><div className="eyebrow"><span className="eyebrow-line" /> YOUR NEXT TURN, SOLVED</div><h1>Find the <em>best</em> play.</h1><p className="intro-copy">Enter the board and your rack. Get the highest-scoring words, ranked and ready to play.</p></div> */}
          <div className="mode-control" role="group" aria-label="Scoring mode"><span className="mode-caption">SCORING</span><div className="mode-switch">
            <button id="classic-mode" className={`mode-option ${mode === "classic" ? "active" : ""}`} aria-pressed={mode === "classic"} onClick={() => changeMode("classic")}>Classic</button>
            <button id="wild-mode" className={`mode-option ${mode === "wild" ? "active" : ""}`} aria-pressed={mode === "wild"} onClick={() => changeMode("wild")}>Wild <span className="wild-dot" /></button>
          </div></div>
        </section>

        <div className="workspace">
          <section className="board-panel panel">
            <div className="panel-heading board-heading">
              <div className="heading-title"><span className="step-number">01</span><div><h2>Game board</h2><p>{showMultiplierEditor ? "Choose a bonus, then click a square to update the layout." : "Click a square and type its letter. Click a tile to replace it."}</p></div></div>
              <div className="board-actions"><button id="load-example" className="text-button" onClick={loadExample}>Try example</button>{IS_DEV && <button className={`text-button multiplier-toggle ${multiplierEdit ? "active" : ""}`} aria-pressed={multiplierEdit} disabled={!layoutLoaded} onClick={toggleMultiplierEdit}>{multiplierEdit ? "Done editing" : "Edit multipliers"}</button>}<button id="clear-board" className="text-button" onClick={() => { setBoard({}); setSelected(null); clearSuggestions(); }}>Clear board <span aria-hidden="true">â†º</span></button></div>
            </div>

            <div className="board-toolbar">
              <div className="board-key"><span className="keyboard-hint">{showMultiplierEditor ? "âœ³" : "âŒ–"}</span><span><b>{showMultiplierEditor ? "Multiplier layout editor" : selectedCoordinates ? coordLabel(selectedCoordinates[0], selectedCoordinates[1]) : "No square selected"}</b><small>{showMultiplierEditor ? layoutSaveState === "loading" ? "Loading shared board layoutâ€¦" : layoutSaveState === "saving" ? "Saving layout to the projectâ€¦" : layoutSaveState === "saved" ? "Saved to the project for sharing." : layoutNotice : selectedTile ? "Type a letter to replace it Â· Backspace clears" : "Click a square, then type its letter"}</small></span></div>
              {!showMultiplierEditor && <div className="tile-editor">
                <label htmlFor="tile-letter">TILE</label>
                <input id="tile-letter" type="text" maxLength="1" autoComplete="off" spellCheck="false" aria-label="Letter for selected square" placeholder="â€”" value={entryLetter} onChange={(event) => updateEntryLetter(event.target.value)} />
                <button className={`blank-toggle ${entryBlank ? "active" : ""}`} title="Mark this tile as a blank worth zero points" aria-pressed={entryBlank} onClick={() => updateEntryBlank(!entryBlank)}>?</button>
                <label htmlFor="tile-value" className="value-label">PTS</label>
                <input id="tile-value" className="value-input" type="number" min="0" max="99999" value={entryValue} aria-label="Current points for selected board tile" disabled={mode !== "wild" || !selectedTile || !entryLetter} onChange={(event) => setTileValue(event.target.value)} />
                {IS_DEV && <><label htmlFor="tile-bonus">BONUS</label><select id="tile-bonus" className="tile-bonus-input" value={entryBonus} aria-label="Visible bonus color for selected board tile" disabled={!selectedTile} onChange={(event) => setTileBonus(event.target.value)}><option value="">None</option><option value="2l">2L</option><option value="3l">3L</option><option value="2w">2W</option><option value="3w">3W</option></select></>}
                <button className="remove-button" title="Remove selected tile" aria-label="Remove selected tile" onClick={removeSelected}>Ã—</button>
              </div>}
            </div>

            {showMultiplierEditor && <div className="multiplier-editbar">
              <label className="multiplier-picker"><span>SET SQUARE TO</span><select value={multiplierValue} onChange={(event) => setMultiplierValue(event.target.value)}>
                <option value="none">Open Â· no multiplier</option><option value="2l">2L Â· double letter</option><option value="3l">3L Â· triple letter</option><option value="2w">2W Â· double word</option><option value="3w">3W Â· triple word</option>
              </select></label>
              <label className="mirror-control"><input type="checkbox" checked={mirrorMultiplierEdits} onChange={(event) => setMirrorMultiplierEdits(event.target.checked)} /><span>Mirror across center</span></label>
              <button className="reset-layout-button" onClick={resetCustomPremiums}>Reset custom edits</button>
            </div>}

            <div className={`board-viewport ${isPanningBoard ? "panning" : ""}`} id="board-viewport" ref={boardRef} onKeyDown={handleBoardKeyDown} onPointerDown={handleBoardPointerDown} onPointerMove={handleBoardPointerMove} onPointerUp={finishBoardPan} onPointerCancel={finishBoardPan} onClickCapture={suppressClickAfterBoardPan}>
              <div className="board" role="grid" aria-label="Letter League game board" style={{ gridTemplateColumns: `repeat(${bounds.maxX - bounds.minX + 1}, var(--cell-size, 38px))` }}>
                {Array.from({ length: cellCount }, (_, index) => {
                  const width = bounds.maxX - bounds.minX + 1;
                  const x = bounds.minX + index % width;
                  const y = bounds.minY + Math.floor(index / width);
                  const key = tileKey(x, y);
                  return <div key={key} data-cell={key}><BoardCell x={x} y={y} tile={calculatedBoard[key]} tileBonus={boardBonuses[key] || ""} mode={mode} customPremiums={customPremiums} selected={selected === key} recommended={recommendationSet.has(key)} multiplierEdit={showMultiplierEditor} onClick={showMultiplierEditor ? editMultiplier : chooseCell} /></div>;
                })}
              </div>
            </div>
            <div className="board-footer"><span className="expansion-note"><span className="expand-icon">â†—</span> Board grows beyond its edges Â· drag or scroll to pan</span><span className="coords-note">CENTER <b>0 Â· 0</b></span></div>
            <div className="legend" aria-label="Board multiplier legend">
              <span><i className="legend-chip triple-word">3W</i> Triple word</span><span><i className="legend-chip double-word">2W</i> Double word</span><span><i className="legend-chip triple-letter">3L</i> Triple letter</span><span><i className="legend-chip double-letter">2L</i> Double letter</span><span><i className="legend-chip normal-cell">Â·</i> Open</span>
            </div>
          </section>

          <aside className="side-column">
            <section className="rack-panel panel">
              <div className="panel-heading compact-heading"><div className="heading-title"><span className="step-number">02</span><div><h2>Your rack</h2><p>Letters available this turn</p></div></div><span className="rack-count">{rackLetters.length} / 7</span></div>
              <div className="rack-input-wrap"><input type="text" value={rack} maxLength={14} autoComplete="off" spellCheck="false" aria-label="Letters on your rack" placeholder="e.g. A E R T S O ?" onChange={(event) => { setRack(event.target.value.toUpperCase().replace(/[^A-Z?]/g, "").slice(0, 7)); clearSuggestions(); }} /><span className="rack-shortcut">?</span></div>
              <div className="rack-tiles" aria-label="Rack letters">{rackLetters.map((letter, index) => <div className={`rack-tile ${letter === "?" ? "blank" : ""}`} key={`${letter}-${index}`}>{letter === "?" ? "?" : letter.toUpperCase()}<small>{LETTER_POINTS[letter]}</small></div>)}</div>
              <div className="rack-help"><span className="blank-symbol">?</span> = blank tile <span className="rack-help-point">Â· 0 pts</span></div>
              <button id="find-moves" className="primary-button" disabled={dictionaryState !== "ready" || !rackLetters.length || searching} onClick={runSearch}><span className="sparkle">âœ³</span>{searching ? "Finding movesâ€¦" : "Find best moves"}<span className="button-arrow">â†—</span></button>
              <div className={`dictionary-status ${dictionaryNotice ? (dictionaryNotice.includes("removed from") ? "ready" : "error") : dictionaryState === "ready" ? "ready" : dictionaryState === "error" ? "error" : ""}`}><span className="status-dot" /><span>{dictionaryNotice || (dictionaryState === "ready" ? `${dictionary.length.toLocaleString()} words ready` : dictionaryState === "error" ? "Could not load words.txt â€” run npm run dev" : "Loading dictionaryâ€¦")}</span></div>
              {IS_DEV && <form className="word-remove-form" onSubmit={(event) => { event.preventDefault(); removeWord(wordToRemove); }}>
                <label htmlFor="remove-word-input">Remove a word manually</label>
                <div className="word-remove-controls"><input id="remove-word-input" type="text" maxLength={15} autoComplete="off" spellCheck="false" placeholder="Type a word" value={wordToRemove} onChange={(event) => setWordToRemove(event.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} /><button type="submit" disabled={Boolean(removingWord)}>Remove</button></div>
              </form>}
            </section>

            <section className="results-panel panel">
              <div className="results-head"><div><div className="results-overline">YOUR TOP PLAYS</div><h2>Moves <span id="result-total">{result ? `Â· ${result.valid}` : "â€”"}</span></h2></div><button className="sort-button" aria-label="Reverse score ordering" onClick={() => setAscending(!ascending)}>SCORE <span>{ascending ? "â†‘" : "â†“"}</span></button></div>
              <div className="results-list">
                {!result ? <div className="empty-results"><div className="empty-glyph"><span>W</span><i>+</i></div><b>Your next move starts here</b><p>Set up the board and your rack, then tap <strong>Find best moves</strong>.</p></div> : sortedMoves.length ? sortedMoves.map((move, index) => <div className={`move-row-wrap ${IS_DEV ? "with-remove" : ""} ${activeMove === move ? "active" : ""}`} key={`${move.direction}-${move.x}-${move.y}-${move.word}`}>
                  <div className="move-row-content">
                    <button type="button" className="move-row" onClick={() => { setActiveMove(move); setSelected(null); }}>
                      <span className="move-rank">{String(index + 1).padStart(2, "0")}</span><span className="move-main"><span className="move-word">{move.word.toUpperCase()}</span><span className="move-detail">{moveDescription(move)}</span>{move.allTilesBonus > 0 && <span className="move-bonus-label">+{move.allTilesBonus} 7-TILE BONUS{move.newTiles.some((tile) => tile.blank) ? " (BLANK)" : ""}</span>}</span><span className="move-score">{move.score}<small>PTS</small></span>
                    </button>
                    {move.secondaryWords?.length > 0 && <div className="secondary-words"><span className="secondary-label">ALSO</span>{move.secondaryWords.map((word) => { const wordScore = move.wordScores?.find((item) => item.word.toLowerCase() === word.toLowerCase())?.score; return <span className="secondary-word" key={word}><span>{word.toUpperCase()}<small className="secondary-score">{Math.round(wordScore || 0)} PTS</small></span>{IS_DEV && <button type="button" className="remove-word-button secondary-remove" aria-label={`Remove secondary word ${word.toUpperCase()} from global word list`} title={`Permanently remove ${word.toUpperCase()} from the global word list`} disabled={Boolean(removingWord)} onClick={() => removeWord(word)}>{removingWord === word ? "â€¦" : "Ã—"}</button>}</span>; })}</div>}
                  </div>
                  {IS_DEV && <button type="button" className="remove-word-button" aria-label={`Remove ${move.word.toUpperCase()} from global word list`} title={`Permanently remove ${move.word.toUpperCase()} from the global word list`} disabled={Boolean(removingWord)} onClick={() => removeWord(move.word)}>{removingWord === move.word ? "â€¦" : "Ã—"}</button>}
                </div>) : <div className="empty-results no-moves"><div className="empty-glyph"><span>â€”</span></div><b>No valid plays found</b><p>Check the board letters and rack, then try again.</p></div>}
              </div>
              {result && <button className="apply-move" disabled={!activeMove} onClick={applyMove}>Apply selected move <span>â†—</span></button>}
              <div className="results-foot"><span>WORDS CHECKED</span><b>{result ? result.checked.toLocaleString() : "â€”"}</b><span className="results-foot-divider" /><span>VALID PLAYS</span><b>{result ? result.valid.toLocaleString() : "â€”"}</b></div>
            </section>

            <section className="value-card panel"><div className="value-card-top"><div><span className="results-overline">LETTER VALUES</span><h3>Tile points</h3></div><span className="value-icon">Aa</span></div><TileValues /><p className="value-note">Classic values Â· board boosts apply when you place a move.</p></section>
          </aside>
        </div>
      </main>
      <footer className="page-footer"><span>LETTER LEAGUE MOVE FINDER</span><span>Dictionary lookups run on this device.</span><a href="https://support-apps.discord.com/hc/en-us/articles/26502196674583-Letter-League-FAQ" target="_blank" rel="noreferrer">How Letter League scoring works â†—</a></footer>

      <dialog ref={helpDialog} className="help-dialog">
        <form method="dialog"><button className="dialog-close" aria-label="Close help">Ã—</button></form>
        <div className="eyebrow"><span className="eyebrow-line" /> QUICK START</div><h2>Set up your turn</h2>
        <ol><li><b>Enter the board.</b> Click a square, then type its letter. Press Backspace or Delete to clear the selected tile; the toolbar editor also works.</li><li><b>Enter your rack.</b> Type up to seven letters. Use <code>?</code> for a blank.</li><li><b>Choose Classic or Wild</b> and find moves. Suggestions show the word, score and placement coordinates.</li></ol>
        <p>The board begins with Letter League's 27Ã—19 opening layout and expands with neutral squares. Use <b>Edit multipliers</b> to correct a square; mirrored edits save automatically and affect move scores.</p>
        <p>Remove a word that is not accepted in game with the <b>Ã—</b> beside the suggested word or any secondary word, or enter it in the manual removal field. Removed words are taken out of the global list and excluded from future searches.</p>
        <form method="dialog"><button className="primary-button dialog-done">Got it</button></form>
      </dialog>
    </div>
  );
}
