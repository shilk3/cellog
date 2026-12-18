// 🆕 New Features for 📘 Knowledge mode: Excel features still in preview
// (Microsoft 365 Insiders), asked three at a time in a pro's weekly study —
// built by tools/edu/build_new.py from Microsoft's own pages. A feature's
// status: "beta" (asked in the study), "ga" (in everyone's Excel now: it
// joins the general questions, mastery kept), "removed" (gone from Excel:
// its questions, mastery and favourites go when the game loads). dropped:
// questions taken out (from any bank) — their mastery and favourites go too.
// promoted: [question ids, OA Robot key] for CompBot Insider commands now in
// the standard CompBot — right both ways round here, mastered there.
// Row: [id, skill, Titan skill, tier, topic, question, answer, wrong1–3].
const EDU_NEW = {
  asOf: "December 2026",
  dropped: ["e60bdcb7", "8a7be48c", "0698122d", "0963f452", "12edf3be", "1918e9f3", "1bffeecc", "1e4bb76b", "3026aa1a", "31d0ea43", "54d94bbc", "57f15089", "5db81aa1", "6e6374e1", "82a90c55", "88bbe687", "8ad1adcb", "9a1382a9", "9fd34e54", "b056a33d", "cfd0a8b2", "d8f272cb", "dc611173", "ea5bf3a4", "fcdfed09", "ffef25bc", "006687e7", "06a43b0c", "07341928", "095083ca", "0d803c85", "1087d8d8", "10edd21a", "138fbed0", "1f55a2b9", "21ea9cf5", "2337d16e", "263fe813", "278f0e11", "2fce0f85", "355395f9", "3e1aaa75", "42de24d4", "44efc0a9", "46296774", "46a8eb1e", "5a5e7489", "5ab3eaa2", "622c67f0", "6408fea0", "68686042", "6af7add7", "6e353a91", "8019e097", "849a5c3c", "8682d337", "88f968e4", "899704f4", "8e96dfd1", "9208cab9", "9caf8261", "9d2ec510", "a198a5f8", "a25309a6", "a6de7015", "b6e4e86a", "ba8ff893", "bd135574", "c140b585", "c5b4e4d7", "c771f57f", "ca062552", "ca9bef32", "cdadae94", "d8498e9f", "d9c2e8c0", "ddc54480", "e07b380b", "e1d59eab", "e511feed", "e59bfe5b", "ecfb90eb", "f2b31edf", "fa56c6df", "fd2f3572", "fe77c294", "ff43a4f9"],
  promoted: [],
  features: [
    {
      id: "lists", name: "Lists and arrays in cells", status: "beta",
      qs: [
        ["81c0af0e", "data", "single", 2, "Lists and arrays in cells", "Which shortcut starts a list in a cell?", "Ctrl+J", "Ctrl+L", "Ctrl+Shift+L", "Alt+L"],
        ["f46460c1", "data", "single", 2, "Lists and arrays in cells", "As you type a list's items, what separates them?", "Commas", "Spaces", "Line breaks", "Pipes (|)"],
        ["70a50c0f", "data", "single", 2, "Lists and arrays in cells", "How do you see a list's individual values?", "Select the icon in the cell", "Hover over the column header", "Press Ctrl+Shift+V", "Open the Name Manager"],
        ["ec58f1dd", "data", "single", 2, "Lists and arrays in cells", "How do you add, remove or edit a list's items?", "Double-click the cell or press F2", "Right-click › Edit Links", "Data › Edit List", "Press Ctrl+E"],
        ["a0902359", "data", "single", 2, "Lists and arrays in cells", "What can you filter a column of lists by?", "One or more individual items in the lists", "The whole text of each cell only", "The first item of each list only", "Nothing — lists can't be filtered"],
        ["590afafb", "data", "single", 2, "Lists and arrays in cells", "A list is in B2. What does =B2 do?", "Spills its values into separate cells", "Returns #VALUE!", "Returns only the first item", "Joins the items with commas"],
        ["8f52dd08", "data", "single", 2, "Lists and arrays in cells", "Which formula keeps an array of 1, 2 and 3 in a single cell?", "={{1;2;3}}", "={1;2;3}", "=LIST(1,2,3)", "=[1;2;3]"],
        ["07032359", "data", "single", 2, "Lists and arrays in cells", "What can't lists and arrays in cells be used as yet?", "Data validation dropdown items", "Values you filter by", "Values a formula references", "Values you edit with F2"],
        ["e95b56fd", "data", "single", 2, "Lists and arrays in cells", "Which of these doesn't read array values in cells as source data yet?", "PivotTables", "Formulas", "Filters", "FLATTEN"],
        ["271fc22d", "data", "single", 2, "Lists and arrays in cells", "What can't Find & Replace do with lists and arrays yet?", "Replace their items", "Find the cells that hold them", "Search the rest of the sheet", "Open at all"],
        ["f02dd026", "data", "single", 2, "Lists and arrays in cells", "Most calculations with nested arrays need which setting?", "Compatibility Version 3", "Manual calculation", "Iterative calculation", "The Excel 97–2003 file format"],
        ["dfb2cfb4", "data", "single", 2, "Lists and arrays in cells", "Where do you set a workbook's Compatibility Version?", "Formulas › Calculation Options", "File › Options › Save", "Review › Protect Workbook", "Data › Queries & Connections"],
        ["e0c7a3cc", "data", "single", 2, "Lists and arrays in cells", "What can switching a workbook to Compatibility Version 3 do?", "Change some existing formulas' results", "Delete its lists", "Turn off dynamic arrays", "Convert it to .xls"],
      ],
    },
    {
      id: "arrayfns", name: "FLATTEN, HAS, HASANY and HASALL", status: "beta",
      qs: [
        ["4fd69247", "math", "single", 1, "FLATTEN, HAS, HASANY and HASALL", "What does FLATTEN do?", "Removes one or more levels of nesting from nested arrays", "Turns a range into one column", "Removes blank cells from a range", "Converts text to numbers"],
        ["39d18e49", "math", "single", 1, "FLATTEN, HAS, HASANY and HASALL", "FLATTEN's arguments, in order?", "array, [pad_value], [levels]", "array, [levels], [pad_value]", "levels, array", "array, [delimiter]"],
        ["82b30189", "math", "single", 1, "FLATTEN, HAS, HASANY and HASALL", "What's FLATTEN's pad_value for?", "Filling in where rows have fewer items (e.g. \"\" for blanks)", "The text between joined items", "How many levels to remove", "The value to return on an error"],
        ["ebd160be", "math", "single", 1, "FLATTEN, HAS, HASANY and HASALL", "What does HAS(array, value) return?", "TRUE if value appears anywhere in array, else FALSE", "How many times value appears", "The position of value", "The value itself, or #N/A"],
        ["2a9a28fc", "math", "single", 1, "FLATTEN, HAS, HASANY and HASALL", "Which function is TRUE if any of several values appear in an array?", "HASANY", "HASALL", "HAS", "XMATCH"],
        ["8b667f69", "math", "single", 1, "FLATTEN, HAS, HASANY and HASALL", "Which function is TRUE only if every one of several values appears in an array?", "HASALL", "HASANY", "HAS", "AND"],
      ],
    },
    {
      id: "import", name: "IMPORTTEXT and IMPORTCSV", status: "beta",
      qs: [
        ["5f049770", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "Which function imports a .txt, .csv or .tsv file into a dynamic array?", "IMPORTTEXT", "TEXTSPLIT", "WEBSERVICE", "FILTERXML"],
        ["f0337b5c", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "What does IMPORTCSV expect?", "Comma delimiters and UTF-8 encoding", "Tabs and UTF-16 encoding", "Semicolons and ANSI encoding", "Whatever delimiter you give it"],
        ["0f91ca1e", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "You leave out IMPORTTEXT's delimiter. What does it split the columns on?", "Tab", "Comma", "Semicolon", "Space"],
        ["476084f1", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "Which of IMPORTTEXT's arguments is required?", "path", "delimiter", "encoding", "locale"],
        ["ff6a24c5", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "What does a negative take_rows do in IMPORTTEXT?", "Counts rows from the end", "Skips every row", "Returns an error", "Takes every row"],
        ["a8aa2f06", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "Do the import functions refresh on their own?", "No — use Data › Refresh All", "Yes, every minute", "Yes, whenever the file changes", "Only when the workbook opens"],
        ["3c543175", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "What does =IMPORTTEXT(\"C:\\Data\\example.txt\",,1) do?", "Imports the file, skipping its first row", "Imports only the first row", "Uses a comma delimiter", "Imports only the first column"],
        ["70fdf5d4", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "How do you import a fixed-width file with IMPORTTEXT?", "Give the column start positions in place of the delimiter, e.g. {1,3}", "Use IMPORTCSV", "Set the delimiter to \" \"", "You can't"],
      ],
    },
    {
      id: "entities", name: "Data types in cells", status: "beta",
      qs: [
        ["b9b53130", "data", "single", 2, "Data types in cells", "What does FORMATNUMBER do?", "Shows the value in that format, even in a General cell", "Changes the cell's number format", "Converts text to a number", "Rounds to the format's decimals"],
        ["4a850fa9", "data", "single", 2, "Data types in cells", "Which reference treats each row of a table as one data type value?", "Table[#Entities]", "Table[#All]", "Table[#Data]", "ENTITY(Table)"],
        ["b917c2a6", "data", "single", 2, "Data types in cells", "Which dot function adds or changes fields on a data type value?", ".SetFields", ".GetFields", ".HasField", ".SetEntityText"],
        ["938c29f8", "data", "single", 2, "Data types in cells", "Which dot function checks whether a data type value has a field?", ".HasField", ".GetFieldNames", ".GetFields", ".RemoveFields"],
        ["a286cdac", "data", "single", 2, "Data types in cells", "Which data types could Excel show in a cell before these new functions?", "Stocks and Geography", "Dates and Times", "Tables", "PivotTables"],
      ],
    },
    {
      id: "errcards", name: "Error cards", status: "beta",
      qs: [
        ["391b93aa", "data", "single", 2, "Error cards", "What does hovering over a formula error's indicator now show?", "What it means, likely causes and Show Calculation Steps", "Only the error's name", "A link to the Help page", "Nothing new"],
      ],
    },
    {
      id: "pqweb", name: "Power Query in Excel for the web", status: "ga", ev: "pq",
      qs: [
        ["baf743cd", "data", "speed", 2, "Power Query in Excel for the web", "How do you open the Power Query Editor in Excel for the web?", "Data › Get Data › Launch Power Query Editor", "Insert › Power Query", "Formulas › Queries", "View › Editor"],
      ],
    },
    {
      id: "lambrary", name: "Lambrary updates", status: "beta", ev: "lam",
      qs: [
        ["c5dbf8b0", "math", "lambda", 2, "Lambrary updates", "You've imported LAMBDAs with VBA. Which macro refreshes Lambrary's tooltips?", "RefreshLambraryIntelliSense", "UpdateLambrary", "Application.Calculate", "RefreshAll"],
        ["a8a2b82c", "math", "lambda", 2, "Lambrary updates", "Where can Lambrary import LAMBDAs from?", "Another open workbook or add-in, a JSON library, or any public HTTPS link", "Only the Name Manager", "Only GitHub Gists", "Only OneDrive"],
      ],
    },
    {
      id: "insider", name: "CompBot Insider commands", status: "beta", ev: "robot",
      qs: [
        ["90e1fd32", "games", "speed", 2, "CompBot Insider commands", "Which CompBot Insider command nests every spilling step of the solve behind the active answer cell into one cell each?", "Nest", "Nest and Pack", "Pack", "Unnest"],
        ["4d996754", "games", "speed", 2, "CompBot Insider commands", "What's the launch code for the CompBot Insider command Nest?", "NST", "NP, FA", "PCK", "UNN"],
        ["bc9583f6", "games", "speed", 2, "CompBot Insider commands", "Which CompBot Insider command turns the whole solve behind the active answer cell into one row?", "Nest and Pack", "Nest", "Pack", "Unpack and Unnest"],
        ["3fb9a793", "games", "speed", 2, "CompBot Insider commands", "What's the launch code for the CompBot Insider command Nest and Pack?", "NP, FA", "NST", "PCK", "UNN"],
        ["fa018b24", "games", "speed", 2, "CompBot Insider commands", "Which CompBot Insider command moves the nested steps behind the active answer cell onto its row, in order, answer last?", "Pack", "Nest and Pack", "Nest", "Unnest"],
        ["a74210da", "games", "speed", 2, "CompBot Insider commands", "What's the launch code for the CompBot Insider command Pack?", "PCK", "NST", "NP, FA", "UNN"],
        ["6c8331ce", "games", "speed", 2, "CompBot Insider commands", "Which CompBot Insider command? The reverse of Nest: every nested step behind the active answer cell spills again.", "Unnest", "Unpack and Unnest", "Nest", "Nest and Pack"],
        ["30cead3d", "games", "speed", 2, "CompBot Insider commands", "What's the launch code for the CompBot Insider command Unnest?", "UNN", "NST", "NP, FA", "PCK"],
        ["fcd55ac9", "games", "speed", 2, "CompBot Insider commands", "Which CompBot Insider command copies one packed row's steps to a scratch area with room for each array, still nested?", "Unpack", "Unpack and Unnest", "Nest", "Nest and Pack"],
        ["bfa5c64f", "games", "speed", 2, "CompBot Insider commands", "What's the launch code for the CompBot Insider command Unpack?", "UPK", "NST", "NP, FA", "PCK"],
        ["bb9ceea1", "games", "speed", 2, "CompBot Insider commands", "Which CompBot Insider command lays out one packed row with every spill visible?", "Unpack and Unnest", "Nest and Pack", "Unnest", "Unpack"],
        ["8bc5c438", "games", "speed", 2, "CompBot Insider commands", "What's the launch code for the CompBot Insider command Unpack and Unnest?", "UU, UNP, UFA", "NST", "NP, FA", "PCK"],
      ],
    },
  ],
};
