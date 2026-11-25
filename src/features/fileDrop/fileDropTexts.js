const TEXTS = {
  en: { title: "Drop to open the workbook", formats: "DocCells or Excel workbook (.dcls, .xlsx)" },
  "fr-FR": { title: "Déposez pour ouvrir le classeur", formats: "Classeur DocCells ou Excel (.dcls, .xlsx)" },
  "es-ES": { title: "Suelte para abrir el libro", formats: "Libro de DocCells o de Excel (.dcls, .xlsx)" },
  "zh-CN": { title: "松开以打开工作簿", formats: "DocCells 或 Excel 工作簿（.dcls、.xlsx）" },
  "zh-TW": { title: "放開以開啟活頁簿", formats: "DocCells 或 Excel 活頁簿（.dcls、.xlsx）" },
  hi: { title: "वर्कबुक खोलने के लिए छोड़ें", formats: "DocCells या Excel वर्कबुक (.dcls, .xlsx)" },
  ru: { title: "Отпустите, чтобы открыть книгу", formats: "Книга DocCells или Excel (.dcls, .xlsx)" },
  pt: { title: "Largue para abrir o livro", formats: "Livro do DocCells ou do Excel (.dcls, .xlsx)" },
  de: { title: "Zum Öffnen der Arbeitsmappe loslassen", formats: "DocCells- oder Excel-Arbeitsmappe (.dcls, .xlsx)" },
  el: { title: "Αφήστε το για να ανοίξει το βιβλίο εργασίας", formats: "Βιβλίο εργασίας DocCells ή Excel (.dcls, .xlsx)" },
  it: { title: "Rilascia per aprire la cartella di lavoro", formats: "Cartella di lavoro DocCells o Excel (.dcls, .xlsx)" },
  nl: { title: "Loslaten om de werkmap te openen", formats: "DocCells- of Excel-werkmap (.dcls, .xlsx)" },
};

export const getFileDropTexts = (locale) => TEXTS[locale] || TEXTS.en;
