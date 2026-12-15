// 🆕 New Features for 📘 Knowledge mode: Excel features still in preview
// (Microsoft 365 Insiders), asked three at a time in a pro's weekly study —
// built by tools/edu/build_new.py from Microsoft's own pages. A feature's
// status: "beta" (asked in the study), "ga" (in everyone's Excel now: it
// joins the general questions, mastery kept), "removed" (gone from Excel:
// its questions, mastery and favourites go when the game loads).
// Row: [id, skill, Titan skill, tier, topic, question, answer, wrong1–3].
const EDU_NEW = {
  asOf: "December 2026",
  features: [
    {
      id: "lists", name: "Lists and arrays in cells", status: "beta",
      qs: [
        ["81c0af0e", "data", "single", 2, "Lists and arrays in cells", "Which shortcut starts a list in a cell?", "Ctrl+J", "Ctrl+L", "Ctrl+Shift+L", "Alt+L"],
        ["8a7be48c", "data", "single", 2, "Lists and arrays in cells", "Where's the ribbon button for a list in a cell?", "Insert › List", "Data › List", "Home › Lists", "Formulas › List"],
        ["f46460c1", "data", "single", 2, "Lists and arrays in cells", "As you type a list's items, what separates them?", "Commas or semicolons (by your region)", "Spaces", "Line breaks", "Pipes (|)"],
        ["70a50c0f", "data", "single", 2, "Lists and arrays in cells", "How do you see a list's individual values?", "Select the icon in the cell", "Hover over the column header", "Press Ctrl+Shift+V", "Open the Name Manager"],
        ["ec58f1dd", "data", "single", 2, "Lists and arrays in cells", "How do you add, remove or edit a list's items?", "Double-click the cell or press F2", "Right-click › Edit Links", "Data › Edit List", "Press Ctrl+E"],
        ["a0902359", "data", "single", 2, "Lists and arrays in cells", "Filtering a column of lists lets you filter by…", "One or more individual items in the lists", "The whole text of each cell only", "The first item of each list only", "Nothing — lists can't be filtered"],
        ["590afafb", "data", "single", 2, "Lists and arrays in cells", "A list is in B2. What does =B2 do?", "Spills its values into separate cells", "Returns #VALUE!", "Returns only the first item", "Joins the items with commas"],
        ["8f52dd08", "data", "single", 2, "Lists and arrays in cells", "Which formula keeps an array of 1, 2 and 3 in a single cell?", "={{1;2;3}}", "={1;2;3}", "=LIST(1,2,3)", "=[1;2;3]"],
        ["07032359", "data", "single", 2, "Lists and arrays in cells", "Lists and arrays in cells can't be used yet as…", "Data validation dropdown items", "Values you filter by", "Values a formula references", "Values you edit with F2"],
        ["e95b56fd", "data", "single", 2, "Lists and arrays in cells", "Which of these doesn't read array values in cells as source data yet?", "PivotTables", "Formulas", "Filters", "FLATTEN"],
        ["271fc22d", "data", "single", 2, "Lists and arrays in cells", "What can't Find & Replace do with lists and arrays yet?", "Replace their items", "Find the cells that hold them", "Search the rest of the sheet", "Open at all"],
        ["f02dd026", "data", "single", 2, "Lists and arrays in cells", "Most calculations with nested arrays need which setting?", "Compatibility Version 3", "Manual calculation", "Iterative calculation", "The Excel 97–2003 file format"],
        ["dfb2cfb4", "data", "single", 2, "Lists and arrays in cells", "Where do you set a workbook's Compatibility Version?", "Formulas › Calculation Options", "File › Options › Save", "Review › Protect Workbook", "Data › Queries & Connections"],
        ["e0c7a3cc", "data", "single", 2, "Lists and arrays in cells", "Switching a workbook to Compatibility Version 3 can…", "Change some existing formulas' results", "Delete its lists", "Turn off dynamic arrays", "Convert it to .xls"],
        ["e60bdcb7", "data", "single", 2, "Lists and arrays in cells", "Lists and arrays in cells are in preview for which Insider channel?", "Beta Channel", "Current Channel (Preview)", "Monthly Enterprise Channel", "Semi-Annual Enterprise Channel"],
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
        ["0f91ca1e", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "IMPORTTEXT's delimiter, if you leave it out?", "Tab", "Comma", "Semicolon", "Space"],
        ["476084f1", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "Which of IMPORTTEXT's arguments is required?", "path", "delimiter", "encoding", "locale"],
        ["ff6a24c5", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "In IMPORTTEXT, a negative take_rows…", "Counts rows from the end", "Skips every row", "Returns an error", "Takes every row"],
        ["a8aa2f06", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "Do the import functions refresh on their own?", "No — use Data › Refresh All", "Yes, every minute", "Yes, whenever the file changes", "Only when the workbook opens"],
        ["3c543175", "data", "speed", 2, "IMPORTTEXT and IMPORTCSV", "What does =IMPORTTEXT(\"C:\\Data\\example.txt\",,1) do?", "Imports the file, skipping its first row", "Imports only the first row", "Uses a comma delimiter", "Imports only the first column"],
      ],
    },
  ],
};
