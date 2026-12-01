import docx
import pdfplumber

doc_path = r'C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.docx'
pdf_path = r'C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.pdf'

doc = docx.Document(doc_path)
print(f"Number of tables in docx: {len(doc.tables)}")

toc_table = doc.tables[0]
print(f"TOC table rows: {len(toc_table.rows)}")
for i, r in enumerate(toc_table.rows[:10]):
    print(f"  row {i:2d}: {[c.text.strip() for c in r.cells]}")

lof_table = doc.tables[1]
print(f"LOF table rows: {len(lof_table.rows)}")
for i, r in enumerate(lof_table.rows):
    print(f"  row {i:2d}: {[c.text.strip() for c in r.cells]}")

with pdfplumber.open(pdf_path) as pdf:
    print(f"\nTotal pages in PDF: {len(pdf.pages)}")
    for p_num in range(1, len(pdf.pages) + 1):
        txt = pdf.pages[p_num - 1].extract_text() or ''
        lines = [l.strip() for l in txt.split('\n') if l.strip()]
        header = lines[0] if lines else 'EMPTY'
        sub = lines[1] if len(lines) > 1 else ''
        for l in lines:
            if any(k in l.upper() for k in ["CHAPTER", "ABSTRACT:", "TABLE OF CONTENTS:", "LIST OF FIGURES", "REFERENCES:"]):
                print(f"Page {p_num:2d}: {l[:60]}")
