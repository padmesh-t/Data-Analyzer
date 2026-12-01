import docx
import pdfplumber

doc_path = r'C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.docx'
pdf_path = r'C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.pdf'

doc = docx.Document(doc_path)
toc_table = doc.tables[0]
lof_table = doc.tables[1]

# Load PDF pages
with pdfplumber.open(pdf_path) as pdf:
    total_pages = len(pdf.pages)
    print(f"Total pages in current PDF: {total_pages}")
    pages_text = {i + 1: pdf.pages[i].extract_text() or '' for i in range(total_pages)}

with open('user_50_pages_dump.txt', 'w', encoding='utf-8') as out:
    for p in range(1, total_pages + 1):
        txt = pages_text[p]
        lines = [l.strip() for l in txt.split('\n') if l.strip()]
        out.write(f"=== PAGE {p:2d} (lines: {len(lines)}) ===\n")
        for l in lines[:10]:
            out.write(f"  {l}\n")
        out.write("\n")

print("Dumped user_50_pages_dump.txt")
