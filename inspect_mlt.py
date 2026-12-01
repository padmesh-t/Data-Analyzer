import pdfplumber

pdf_path = r'C:\Users\padme\Downloads\MLT_FINAL_REPORT_FINALIZED.pdf'
with pdfplumber.open(pdf_path) as pdf:
    print('Total pages:', len(pdf.pages))
    for i in range(min(15, len(pdf.pages))):
        p = pdf.pages[i]
        print(f"\n=== PAGE {i+1} (w={p.width:.1f}, h={p.height:.1f}) ===")
        # Check rects
        border_rects = [r for r in p.rects if r['width'] > 200 or r['height'] > 200]
        for br in border_rects:
            print(f"  Rect: ({br['x0']:.1f}, {br['top']:.1f}) -> ({br['x1']:.1f}, {br['bottom']:.1f}) w={br['width']:.1f}, h={br['height']:.1f}")
        
        # Check text
        text = p.extract_text() or ''
        lines = [l.strip() for l in text.split('\n') if l.strip()]
        for l in lines[:6]:
            print(f"  Text: {l[:80]}")
