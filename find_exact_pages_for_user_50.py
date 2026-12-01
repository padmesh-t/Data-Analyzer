import docx
import pdfplumber

doc_path = r'C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.docx'
pdf_path = r'C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.pdf'

doc = docx.Document(doc_path)
toc_table = doc.tables[0]
lof_table = doc.tables[1]

with pdfplumber.open(pdf_path) as pdf:
    total_pages = len(pdf.pages)
    pages_text = {i + 1: pdf.pages[i].extract_text() or '' for i in range(total_pages)}

with open('detected_user_50_mapping.txt', 'w', encoding='utf-8') as out:
    out.write(f"Total pages in current PDF: {total_pages}\n\n")
    out.write("=== TABLE OF CONTENTS MAPPING ===\n")
    
    for r_idx, row in enumerate(toc_table.rows[1:], start=1):
        sno = row.cells[0].text.strip()
        title = row.cells[1].text.strip()
        old_val = row.cells[2].text.strip()
        
        # Front matter handling
        if sno == "I":
            found_p = 1
        elif sno == "II":
            found_p = 2
        elif sno == "III":
            found_p = 3
        elif title.startswith("ABSTRACT"):
            found_p = 1
        elif "LIST OF FIGURES" in title:
            found_p = 5
        else:
            # Search from page 7 onwards (body starts on page 7)
            clean_title = "".join(title.split()).lower()
            # If title starts with a number like 1.1, 1.2, 2.1, extract section number
            sec_num = title.split()[0] if title and (title[0].isdigit() or title.startswith("CHAPTER")) else ""
            
            found_p = None
            for p in range(7, total_pages + 1):
                txt = pages_text[p]
                txt_clean = "".join(txt.split()).lower()
                
                # Check for clean title
                # take first 30 chars of clean title
                search_sub = clean_title[:25]
                if search_sub in txt_clean:
                    found_p = p
                    break
                    
            if not found_p and sec_num:
                # try searching for section number at line start
                for p in range(7, total_pages + 1):
                    for line in pages_text[p].split('\n'):
                        line_s = line.strip()
                        if line_s.startswith(sec_num):
                            found_p = p
                            break
                    if found_p:
                        break
                        
        out.write(f"Row {r_idx:2d} | SNO: {sno:3s} | TITLE: {title[:55]:55s} | OLD: {old_val:>3s} => NEW: {str(found_p):>3s}\n")

    out.write("\n=== LIST OF FIGURES MAPPING ===\n")
    for r_idx, row in enumerate(lof_table.rows[1:], start=1):
        sno = row.cells[0].text.strip()
        title = row.cells[1].text.strip()
        old_val = row.cells[2].text.strip()
        
        # Extract FIG number, e.g. FIG 3.1
        fig_key = title.split(':')[0].strip() if ':' in title else title[:7]
        fig_clean = "".join(fig_key.split()).lower()
        
        found_p = None
        for p in range(7, total_pages + 1):
            txt = pages_text[p]
            txt_clean = "".join(txt.split()).lower()
            if fig_clean in txt_clean:
                found_p = p
                break
                
        out.write(f"Row {r_idx:2d} | SNO: {sno:3s} | FIG: {title[:55]:55s} | OLD: {old_val:>3s} => NEW: {str(found_p):>3s}\n")

print("Wrote detected_user_50_mapping.txt")
