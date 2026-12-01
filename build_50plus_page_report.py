"""
build_50plus_page_report.py
Master report compiler for the Data-Taker (Data-Analyzer) Project.
Generates an exhaustive, thesis-level publication report (Target: >= 50 pages).
Applies exact MLT page borders (1pt single border offset 24pt from page boundary).
"""

import os
import sys
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

from report_helpers import (
    set_cell_margins, set_cell_shading, set_table_borders,
    add_styled_table, add_callout, add_code_block
)

import chapter_text_extended as cte
import chapter_text_part1 as ctp1
import chapter_text_part2 as ctp2
import chapter_text_part3 as ctp3
import chapter_text_part4 as ctp4
import report_tables_extended as rte

def apply_page_border(section):
    """Applies a continuous 1pt outer rectangular page border offset by 24pt, matching MLT report."""
    sectPr = section._sectPr
    pgBorders_xml = parse_xml(
        f'<w:pgBorders {nsdecls("w")} w:offsetFrom="page">'
        f'<w:top w:val="single" w:sz="8" w:space="24" w:color="000000"/>'
        f'<w:left w:val="single" w:sz="8" w:space="24" w:color="000000"/>'
        f'<w:bottom w:val="single" w:sz="8" w:space="24" w:color="000000"/>'
        f'<w:right w:val="single" w:sz="8" w:space="24" w:color="000000"/>'
        f'</w:pgBorders>'
    )
    sectPr.append(pgBorders_xml)

def build_report():
    print("[1/6] Initializing Document with MLT Page Borders & Margins...")
    doc = docx.Document()
    
    # Page setup - A4 with MLT margins: ~0.85 in
    section = doc.sections[0]
    section.page_width = Inches(8.27)
    section.page_height = Inches(11.69)
    section.left_margin = Inches(0.85)
    section.right_margin = Inches(0.85)
    section.top_margin = Inches(0.85)
    section.bottom_margin = Inches(0.85)
    apply_page_border(section)
    
    # Base Normal Style: Times New Roman, 12pt, 1.15 line spacing, 6pt after
    normal_style = doc.styles['Normal']
    normal_style.font.name = 'Times New Roman'
    normal_style.font.size = Pt(12)
    normal_style.font.color.rgb = RGBColor(15, 23, 42)
    normal_style.paragraph_format.line_spacing = 1.15
    normal_style.paragraph_format.space_after = Pt(6)
    
    # Header / Footer
    header = section.header
    hp = header.paragraphs[0]
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    hrun = hp.add_run("23ADR304 Artificial Intelligence | Data-Taker Project Report")
    hrun.font.name = "Times New Roman"
    hrun.font.size = Pt(8.5)
    hrun.font.color.rgb = RGBColor(100, 116, 139)
    
    footer = section.footer
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    frun = fp.add_run("Page ")
    frun.font.name = "Times New Roman"
    frun.font.size = Pt(9)
    frun.font.color.rgb = RGBColor(100, 116, 139)
    fldSimple = parse_xml(r'<w:fldSimple %s w:instr="PAGE"/>' % nsdecls('w'))
    fp._p.append(fldSimple)

    # Asset directories
    asset_dir = r"C:\Users\padme\.gemini\antigravity\brain\62ba8e42-fda0-43d1-b04a-cd35b322e93a\scratch\report_assets"
    upload_dir = r"C:\Users\padme\.gemini\antigravity\brain\62ba8e42-fda0-43d1-b04a-cd35b322e93a\.user_uploaded"

    def add_chapter_title(text):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(16)
        p.paragraph_format.space_after = Pt(8)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(text.upper() if not text.isupper() else text)
        r.font.name = "Times New Roman"
        r.font.size = Pt(15)
        r.font.bold = True
        r.font.color.rgb = RGBColor(15, 23, 42)
        
    def add_section_heading(text):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(14)
        p.paragraph_format.space_after = Pt(4)
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        r = p.add_run(text)
        r.font.name = "Times New Roman"
        r.font.size = Pt(13)
        r.font.bold = True
        r.font.color.rgb = RGBColor(15, 23, 42)
        
    def add_body(text):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.line_spacing = 1.18
        p.paragraph_format.space_after = Pt(6)
        r = p.add_run(text)
        r.font.name = "Times New Roman"
        r.font.size = Pt(11.5)
        r.font.color.rgb = RGBColor(30, 41, 59)

    def add_bullet(text):
        p = doc.add_paragraph(style='List Bullet')
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.line_spacing = 1.18
        p.paragraph_format.space_after = Pt(4)
        parts = text.split(":", 1)
        if len(parts) == 2:
            r_bold = p.add_run(parts[0] + ":")
            r_bold.font.name = "Times New Roman"
            r_bold.font.size = Pt(11.5)
            r_bold.font.bold = True
            r_bold.font.color.rgb = RGBColor(15, 23, 42)
            
            r_rest = p.add_run(parts[1])
            r_rest.font.name = "Times New Roman"
            r_rest.font.size = Pt(11.5)
            r_rest.font.color.rgb = RGBColor(30, 41, 59)
        else:
            r = p.add_run(text)
            r.font.name = "Times New Roman"
            r.font.size = Pt(11.5)
            r.font.color.rgb = RGBColor(30, 41, 59)

    def add_image_figure(path, caption, width_in=6.4):
        if not os.path.exists(path):
            print(f"[WARN] Image path missing: {path}")
            return
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(2)
        run = p.add_run()
        run.add_picture(path, width=Inches(width_in))
        
        cap_p = doc.add_paragraph()
        cap_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cap_p.paragraph_format.space_before = Pt(2)
        cap_p.paragraph_format.space_after = Pt(8)
        c_run = cap_p.add_run(caption)
        c_run.font.name = "Times New Roman"
        c_run.font.size = Pt(10)
        c_run.font.bold = True
        c_run.font.color.rgb = RGBColor(30, 41, 59)

    def render_table_dict(t_dict, header_bg="1E293B"):
        p_cap = doc.add_paragraph()
        p_cap.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p_cap.paragraph_format.space_before = Pt(10)
        p_cap.paragraph_format.space_after = Pt(3)
        r_cap = p_cap.add_run(t_dict["title"])
        r_cap.font.name = "Times New Roman"
        r_cap.font.size = Pt(10.5)
        r_cap.font.bold = True
        r_cap.font.color.rgb = RGBColor(30, 41, 59)
        add_styled_table(doc, t_dict["headers"], t_dict["rows"], col_widths=t_dict.get("col_widths"), header_bg=header_bg)

    # =========================================================================
    # 1. ABSTRACT (Page 1)
    # =========================================================================
    print("[2/6] Building Abstract & Front Matter...")
    add_chapter_title("ABSTRACT:")
    for para in cte.ABSTRACT_TEXT:
        add_body(para)
        
    p_kw = doc.add_paragraph()
    p_kw.paragraph_format.space_before = Pt(8)
    p_kw.paragraph_format.space_after = Pt(12)
    r_kwh = p_kw.add_run("Keywords: ")
    r_kwh.font.name = "Times New Roman"
    r_kwh.font.size = Pt(11)
    r_kwh.font.bold = True
    r_kwt = p_kw.add_run(cte.ABSTRACT_KEYWORDS)
    r_kwt.font.name = "Times New Roman"
    r_kwt.font.size = Pt(10.5)
    r_kwt.font.italic = True
    
    doc.add_page_break()

    # =========================================================================
    # 2. TABLE OF CONTENTS
    # =========================================================================
    add_chapter_title("TABLE OF CONTENTS:")
    toc_data = [
        ["I", "TITLE / COVER PAGE", "1"],
        ["II", "BONAFIDE CERTIFICATE", "2"],
        ["III", "CONTINUOUS ASSESSMENT & EVALUATION DOSSIER", "3"],
        ["IV", "ABSTRACT:", "1"],
        ["V", "LIST OF FIGURES & ABBREVIATIONS:", "5"],
        ["1", "INTRODUCTION:", "7"],
        ["", "1.1 Overview & Historical Evolution of Relational Systems", "7"],
        ["", "1.2 Enterprise Data Democratization & The Analytical Bottleneck", "7"],
        ["", "1.3 Problem Statement & Research Challenges", "8"],
        ["", "1.4 Objectives of the Proposed System", "9"],
        ["", "1.5 Scope and Industrial Significance", "10"],
        ["", "1.6 Key Technical Innovations & Contributions", "10"],
        ["", "1.7 Organization & Structural Roadmap of the Report", "11"],
        ["2", "LITERATURE REVIEW:", "13"],
        ["", "2.1 Introduction to Natural Language Database Querying", "13"],
        ["", "2.2 Evolution of Semantic Parsing & Classical NLIDB Architectures", "13"],
        ["", "2.3 Statistical Machine Learning & Early Neural Parsers", "14"],
        ["", "2.4 Large Language Models in Relational Query Synthesis", "14"],
        ["", "2.5 Canonical Text-to-SQL Benchmark Datasets & Comparative Metrics", "15"],
        ["", "2.6 Dynamic Schema Introspection & Contextual RAG", "16"],
        ["", "2.7 Automated Visualization Recommendation Heuristics", "16"],
        ["", "2.8 Security Vulnerabilities, AST Query Sandboxing & Multi-Tenant Isolation", "17"],
        ["", "2.9 Comparative Analysis Matrix & Research Gap Summary", "17"],
        ["3", "SYSTEM DESIGN AND METHODOLOGY:", "19"],
        ["", "3.1 Introduction", "19"],
        ["", "3.2 Existing Method & Inherent Operational Deficiencies", "19"],
        ["", "3.3 Proposed System Architecture", "20"],
        ["", "3.4 Mathematical Formulations & Optimization Algorithms (Formulations 3.1–3.9)", "23"],
        ["", "3.5 Algorithmic Pseudocode Specifications (Algorithms 3.1–3.4)", "25"],
        ["", "3.6 Hardware and Software Requirements (Table 3.2 & 3.3)", "27"],
        ["", "3.7 Containerized Deployment Topology & High Availability", "28"],
        ["", "3.8 Multi-Tenant Relational Entity-Relationship Model (Table 3.4)", "29"],
        ["4", "IMPLEMENTATION:", "32"],
        ["", "4.1 System Overview & Microservice Module Topology", "32"],
        ["", "4.2 Dynamic Database Schema Introspector Module", "32"],
        ["", "4.3 Dialect-Aware Agentic LLM Orchestrator", "32"],
        ["", "4.4 Abstract Syntax Tree (AST) Security Guard (Fig 4.1)", "33"],
        ["", "4.5 Dynamic Data-to-Visualization Heuristics Engine (Fig 4.2)", "34"],
        ["", "4.6 Reactive Next.js 14 Frontend & Recharts Visualizer", "34"],
        ["", "4.7 Multi-Tenant RBAC & Live WebSocket Health Monitoring", "34"],
        ["", "4.8 Asynchronous Execution Pipeline & Comprehensive Audit Telemetry", "35"],
        ["5", "CODE & TESTING:", "36"],
        ["", "5.1 Production Code Implementation Excerpts (Listings 5.1–5.7)", "36"],
        ["", "5.2 Automated Testing Architecture & Pytest Verification Framework (Table 5.1)", "39"],
        ["", "5.3 Granular Unit & Integration Test Case Specifications (Table 5.2)", "40"],
        ["", "5.4 NL-to-SQL Synthesis Accuracy & Execution Benchmarks (Table 5.3)", "41"],
        ["", "5.5 Cross-Dialect SQL Translation Fidelity Benchmarks (Table 5.4)", "42"],
        ["", "5.6 Security Hardening & Penetration Attack Resistance (Table 5.5)", "43"],
        ["", "5.7 Latency, Token Consumption & Redis SWR Caching Benchmarks (Table 5.6)", "43"],
        ["", "5.8 Scalability Analysis & Concurrent Stress Testing (Table 5.7)", "44"],
        ["6", "OUTPUT SCREENSHOTS:", "46"],
        ["", "6.1 Architectural Workflow & Production Interface Overview", "46"],
        ["", "6.2 Natural Language Query Console & SQL Trace (Fig 6.1)", "46"],
        ["", "6.3 Role Distribution Pie Chart Widget with Pareto Slicing (Fig 6.2)", "46"],
        ["", "6.4 Multi-Widget Draggable/Resizable Executive Dashboard Grid (Fig 6.3)", "47"],
        ["", "6.5 Live Database Connection & Schema Introspection UI (Fig 6.4)", "48"],
        ["", "6.6 End-to-End Operational Case Study: Enterprise Sales Intelligence", "48"],
        ["", "6.7 Quantitative Usability Evaluation & User Experience Telemetry (Table 6.1)", "49"],
        ["7", "CONCLUSION:", "50"],
        ["", "7.1 Summary of Technical Achievements & Contributions", "50"],
        ["", "7.2 Methodological Limitations & Known Constraints", "50"],
        ["", "7.3 Future Research Enhancements & Technological Roadmap", "50"],
        ["", "7.4 Concluding Remarks", "51"],
        ["8", "REFERENCES:", "52"]
    ]
    add_styled_table(doc, ["S.NO.", "TITLE", "PAGE NO"], toc_data, col_widths=[0.8, 5.0, 0.9], header_bg="1E293B")
    doc.add_page_break()

    # =========================================================================
    # 3. LIST OF FIGURES & ABBREVIATIONS
    # =========================================================================
    add_chapter_title("LIST OF FIGURES & ABBREVIATIONS:")
    
    p_lf = doc.add_paragraph()
    p_lf.paragraph_format.space_before = Pt(8)
    p_lf.paragraph_format.space_after = Pt(4)
    r_lf = p_lf.add_run("LIST OF FIGURES")
    r_lf.font.name = "Times New Roman"
    r_lf.font.size = Pt(12)
    r_lf.font.bold = True
    
    lof_data = [
        ["1", "FIG 3.1: Data-Taker Multi-Tier System Architecture Diagram", "21"],
        ["2", "FIG 3.2: End-to-End Query Processing & Execution Workflow Pipeline", "22"],
        ["3", "FIG 4.1: Abstract Syntax Tree (AST) Security Guard & Sandboxing Flowchart", "33"],
        ["4", "FIG 4.2: Dynamic Data-to-Visualization Classification Heuristic Model", "34"],
        ["5", "FIG 6.1: Natural Language Analytics Query Console & Real-Time SQL Trace", "46"],
        ["6", "FIG 6.2: Dynamic Pie Chart Visualization & Sliced Role Distribution Widget", "47"],
        ["7", "FIG 6.3: Multi-Widget Draggable/Resizable Executive Dashboard Grid", "48"],
        ["8", "FIG 6.4: Live Database Connection Management & Schema Introspection UI", "48"]
    ]
    add_styled_table(doc, ["SNO", "FIGURE NAME", "PAGE NO"], lof_data, col_widths=[0.6, 5.2, 0.9], header_bg="1E293B")
    
    p_ab = doc.add_paragraph()
    p_ab.paragraph_format.space_before = Pt(14)
    p_ab.paragraph_format.space_after = Pt(4)
    r_ab = p_ab.add_run("ABBREVIATIONS:")
    r_ab.font.name = "Times New Roman"
    r_ab.font.size = Pt(12)
    r_ab.font.bold = True
    
    abbr_data = [
        ["1", "AI", "Artificial Intelligence"],
        ["2", "LLM", "Large Language Model"],
        ["3", "SQL", "Structured Query Language"],
        ["4", "NL-to-SQL", "Natural Language to Structured Query Language Translation"],
        ["5", "AST", "Abstract Syntax Tree"],
        ["6", "BI", "Business Intelligence"],
        ["7", "RBAC", "Role-Based Access Control"],
        ["8", "DDL", "Data Definition Language (CREATE, DROP, ALTER, TRUNCATE)"],
        ["9", "DML", "Data Manipulation Language (SELECT, INSERT, UPDATE, DELETE)"],
        ["10", "RDBMS", "Relational Database Management System"],
        ["11", "API", "Application Programming Interface"],
        ["12", "JWT", "JSON Web Token"],
        ["13", "REST", "Representational State Transfer"],
        ["14", "SWR", "Stale-While-Revalidate Caching Mechanism"],
        ["15", "KPI", "Key Performance Indicator"],
        ["16", "JSON", "JavaScript Object Notation"],
        ["17", "SVG", "Scalable Vector Graphics"],
        ["18", "SPA", "Single-Page Application"],
        ["19", "ASGI", "Asynchronous Server Gateway Interface"],
        ["20", "RAG", "Retrieval-Augmented Generation"]
    ]
    add_styled_table(doc, ["SNO", "ABBREVIATION", "EXPANSION / MEANING"], abbr_data, col_widths=[0.6, 1.8, 4.3], header_bg="1E293B")
    doc.add_page_break()

    # =========================================================================
    # 4. CHAPTER 1: INTRODUCTION
    # =========================================================================
    print("[3/6] Building Chapter 1 & Chapter 2...")
    add_chapter_title(ctp1.CH1_TITLE)
    for sec in ctp1.CH1_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            if p_text.startswith("Primary Engineering Objectives:") or p_text.startswith("Secondary Research Objectives:") or p_text.startswith("1. Multi-Dialect") or p_text.startswith("1. Dynamic Zero"):
                for line in p_text.split("\n"):
                    if line.strip().startswith("•") or (line.strip() and line.strip()[0].isdigit() and line.strip()[1] in ['.', ' ']):
                        add_bullet(line.strip().lstrip("• "))
                    elif line.strip():
                        add_body(line.strip())
            elif "\n\n•" in p_text:
                parts = p_text.split("\n\n•")
                add_body(parts[0])
                for bullet_part in parts[1:]:
                    add_bullet(bullet_part.strip())
            else:
                add_body(p_text)
                
    doc.add_page_break()

    # =========================================================================
    # 5. CHAPTER 2: LITERATURE REVIEW
    # =========================================================================
    add_chapter_title(ctp1.CH2_TITLE)
    for sec in ctp1.CH2_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
        if "2.5 Canonical" in sec["heading"]:
            render_table_dict(rte.TABLE_2_1_BENCHMARKS)
        elif "2.9 Comparative" in sec["heading"]:
            render_table_dict(rte.TABLE_2_2_COMPARATIVE)
            render_table_dict(rte.TABLE_2_3_RESEARCH_GAPS)
            
    doc.add_page_break()

    # =========================================================================
    # 6. CHAPTER 3: SYSTEM DESIGN AND METHODOLOGY
    # =========================================================================
    print("[4/6] Building Chapter 3...")
    add_chapter_title(ctp2.CH3_TITLE)
    for sec in ctp2.CH3_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
        if "3.3 Proposed System Architecture" in sec["heading"]:
            add_image_figure(os.path.join(asset_dir, "fig3_1_architecture.png"), "FIG 3.1: Data-Taker Multi-Tier System Architecture Diagram")
            add_image_figure(os.path.join(asset_dir, "fig3_2_workflow.png"), "FIG 3.2: End-to-End Query Processing & Execution Workflow Pipeline")
            render_table_dict(rte.TABLE_3_1_SUBSYSTEMS)
            
        elif "3.4 Mathematical Formulations" in sec["heading"]:
            for form in ctp2.MATHEMATICAL_FORMULATIONS:
                add_callout(doc, form['math'], title=f"{form['id']}: {form['title']}", bg="EFF6FF", border="1E3A8A")
                
    # Add Pseudocode Algorithms
    add_section_heading("3.5 Algorithmic Pseudocode Specifications")
    add_body("Below are the formal algorithmic specifications governing the core autonomous routines of the Data-Taker processing engine:")
    for algo in ctp2.CH3_ALGORITHMS:
        add_code_block(doc, algo['code'], caption=f"{algo['id']}: {algo['title']}")
        
    for sec in ctp2.CH3_SECTIONS_PART2:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
        if "3.5 Hardware and Software" in sec["heading"]:
            render_table_dict(rte.TABLE_3_2_HARDWARE)
            render_table_dict(rte.TABLE_3_3_SOFTWARE)
        elif "3.7 Multi-Tenant" in sec["heading"]:
            render_table_dict(rte.TABLE_3_4_DATA_DICTIONARY)
            
    doc.add_page_break()

    # =========================================================================
    # 7. CHAPTER 4: IMPLEMENTATION
    # =========================================================================
    print("[5/6] Building Chapter 4 & Chapter 5...")
    add_chapter_title(ctp3.CH4_TITLE)
    for sec in ctp3.CH4_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
        if "4.4 Abstract Syntax Tree" in sec["heading"]:
            add_image_figure(os.path.join(asset_dir, "fig4_1_security_ast.png"), "FIG 4.1: Abstract Syntax Tree (AST) Security Guard & Sandboxing Flowchart")
        elif "4.5 Dynamic Data-to-Visualization" in sec["heading"]:
            add_image_figure(os.path.join(asset_dir, "fig4_2_viz_heuristics.png"), "FIG 4.2: Dynamic Data-to-Visualization Classification Heuristic Model")
            
    doc.add_page_break()

    # =========================================================================
    # 8. CHAPTER 5: CODE & TESTING
    # =========================================================================
    add_chapter_title(ctp3.CH5_TITLE)
    for sec in ctp3.CH5_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
    # Add 7 Code Listings
    for code_item in ctp3.PRODUCTION_CODE_LISTINGS:
        add_code_block(doc, code_item["code"], caption=f"{code_item['id']}: {code_item['title']}")
        
    for sec in ctp4.CH5_TESTING_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
        if "5.2 Automated Testing" in sec["heading"]:
            render_table_dict(rte.TABLE_5_1_PYTEST_BREAKDOWN)
            render_table_dict(rte.TABLE_5_2_TEST_SPECIFICATIONS)
        elif "5.3 NL-to-SQL Synthesis" in sec["heading"]:
            render_table_dict(rte.TABLE_5_3_ACCURACY_BENCHMARKS)
        elif "5.4 Cross-Dialect" in sec["heading"]:
            render_table_dict(rte.TABLE_5_4_CROSS_DIALECT)
        elif "5.5 Security Hardening" in sec["heading"]:
            render_table_dict(rte.TABLE_5_5_SECURITY_RESULTS)
        elif "5.6 Latency" in sec["heading"]:
            render_table_dict(rte.TABLE_5_6_LATENCY_METRICS)
        elif "5.7 Scalability Analysis" in sec["heading"]:
            render_table_dict(rte.TABLE_5_7_SCALABILITY_STRESS)
            
    doc.add_page_break()

    # =========================================================================
    # 9. CHAPTER 6: OUTPUT SCREENSHOTS & OPERATIONAL WALKTHROUGH
    # =========================================================================
    print("[6/6] Building Chapter 6, Chapter 7 & References...")
    add_chapter_title(ctp4.CH6_TITLE)
    for sec in ctp4.CH6_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
        if "6.2 Natural Language" in sec["heading"]:
            add_image_figure(os.path.join(upload_dir, "media_1790379202448.png"), "FIG 6.1: Natural Language Analytics Query Console & Real-Time SQL Generation Trace")
        elif "6.3 Role Distribution" in sec["heading"]:
            add_image_figure(os.path.join(upload_dir, "media_1790406280508.png"), "FIG 6.2: Dynamic Pie Chart Visualization & Sliced Role Distribution Widget")
        elif "6.4 Multi-Widget" in sec["heading"]:
            add_image_figure(os.path.join(upload_dir, "media_1790403968233.png"), "FIG 6.3: Multi-Widget Draggable/Resizable Executive Dashboard Grid")
        elif "6.5 Live Database" in sec["heading"]:
            add_image_figure(os.path.join(upload_dir, "media_1790334092495.png"), "FIG 6.4: Live Database Connection Management & Schema Introspection UI")
        elif "6.7 Quantitative Usability" in sec["heading"]:
            render_table_dict(rte.TABLE_6_1_SUS_SURVEY)
            
    doc.add_page_break()

    # =========================================================================
    # 10. CHAPTER 7: CONCLUSION & FUTURE SCOPE
    # =========================================================================
    add_chapter_title(ctp4.CH7_TITLE)
    for sec in ctp4.CH7_SECTIONS:
        add_section_heading(sec["heading"])
        for p_text in sec["paragraphs"]:
            add_body(p_text)
            
    doc.add_page_break()

    # =========================================================================
    # 11. CHAPTER 8: REFERENCES
    # =========================================================================
    add_chapter_title(ctp4.CH8_TITLE)
    add_body(ctp4.CH8_INTRO)
    for ref in ctp4.REFERENCES_LIST:
        p_ref = doc.add_paragraph()
        p_ref.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p_ref.paragraph_format.line_spacing = 1.15
        p_ref.paragraph_format.space_after = Pt(4)
        r_ref = p_ref.add_run(ref)
        r_ref.font.name = "Times New Roman"
        r_ref.font.size = Pt(10)
        r_ref.font.color.rgb = RGBColor(30, 41, 59)

    out_path = r"C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.docx"
    doc.save(out_path)
    print(f"\nReport assembled successfully! Saved to: {out_path}")

if __name__ == "__main__":
    build_report()
