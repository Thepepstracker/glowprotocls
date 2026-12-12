'use strict';
// Research guides (12 Dec 2026). Server-rendered pages at /research/ and /research/<slug>.
// Facts only, each with its published source. No dosing, no use instructions, no health claims.
// Reconstitution questions go to pepguide.me/reconstitution and the Skool community.
const seo = require('./seo.cjs');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const PUBLISHED = '2026-12-12';

const GUIDES = [
 {
  slug: 'kpv', name: 'KPV', match: /\bkpv\b/i,
  title: 'KPV Peptide: A Research Guide (Lys-Pro-Val)',
  description: 'What the KPV tripeptide is, where it comes from, what published research has looked at, and how researchers store it. Sources cited. Research use only.',
  lead: 'KPV is a three–amino-acid peptide taken from the end of a larger hormone. Here is what it is, what the published papers studied, and what is still unknown.',
  facts: [['Sequence', 'Lys-Pro-Val (K-P-V)'], ['Formula', 'C16H30N4O4'], ['Molar mass', '342.44 g/mol'], ['CAS number', '67727-97-3'], ['Type', 'Tripeptide']],
  sections: [
   ['What is KPV?', '<p>KPV is the last three amino acids — lysine, proline and valine — of alpha-melanocyte-stimulating hormone (α-MSH), a peptide hormone the body makes naturally. Researchers became interested in it because this short end piece appears to carry some of the activity of the full hormone.</p>'],
   ['What has been studied', '<ul><li><strong>Inflammation pathways.</strong> A 2008 review in <em>Endocrine Reviews</em> (Brzoska and colleagues) covers α-MSH and its fragments, including KPV, and their effects on inflammation signaling.</li><li><strong>Gut models.</strong> A 2008 study in <em>Gastroenterology</em> (Dalmasso and colleagues) reported that KPV is taken up by the PepT1 transporter in intestinal cells and reduced intestinal inflammation in mouse models.</li><li><strong>Skin.</strong> KPV appears as an ingredient in some cosmetic products.</li></ul><p>The published work is cell and animal research. We did not find completed human clinical trials.</p>'],
   ['Status', '<p>KPV is not an approved drug in the United States. It is sold for laboratory research.</p>'],
  ],
  sources: [['KPV tripeptide — Wikipedia', 'https://en.wikipedia.org/wiki/KPV_tripeptide'], ['Brzoska T et al. Endocrine Reviews 2008;29(5):581-602', 'https://pubmed.ncbi.nlm.nih.gov/18612139/']],
  keywords: 'kpv peptide, kpv, lys-pro-val, kpv research',
 },
 {
  slug: 'ghk-cu', name: 'GHK-Cu', match: /\bghk/i,
  title: 'GHK-Cu Copper Peptide: A Research Guide',
  description: 'GHK-Cu explained: the copper tripeptide found in human plasma, its history since 1973, the skin and wound studies, and how it is stored. Sources cited.',
  lead: 'GHK-Cu is a small copper-binding peptide found naturally in human blood. It is one of the most studied peptides in skincare. Here is what the research says.',
  facts: [['Sequence', 'Gly-His-Lys, bound to copper'], ['Cosmetic (INCI) name', 'Copper tripeptide-1'], ['First isolated', '1973, from human plasma (Pickart)'], ['Type', 'Tripeptide–copper complex']],
  sections: [
   ['What is GHK-Cu?', '<p>GHK is a three–amino-acid peptide (glycine, histidine, lysine) that binds copper tightly. Dr. Loren Pickart first isolated it from human plasma albumin in 1973, and its sequence was published in 1977. In skincare it is listed as <em>copper tripeptide-1</em>.</p><p>A 2015 review reports plasma levels of about 200 ng/mL at age 20, falling to about 80 ng/mL by age 60.</p>'],
   ['What has been studied', '<ul><li><strong>Wound healing in animals.</strong> Studies in rats, mice, pigs, rabbits and dogs looked at wound closure and tissue repair.</li><li><strong>Skin in people.</strong> Cosmetic studies reviewed by Pickart in 2015 include a 12-week face cream study in 71 women, a 12-week eye cream study in 41 women, and a 12-week study in 67 women aged 50 to 59.</li><li><strong>Gene expression.</strong> Using the Broad Institute’s Connectivity Map, researchers reported that GHK is linked to changes in the activity of thousands of genes. That is a computer-based analysis, not a clinical result.</li></ul>'],
   ['In serums and topicals', '<p>Copper peptide serums are among the most searched peptide skincare products. Glow Lab Protocols carries peptide serums as well as research-grade GHK-Cu vials.</p>'],
   ['Status', '<p>GHK-Cu is a common cosmetic ingredient. It is not an approved drug in the United States. Vials are sold for laboratory research.</p>'],
  ],
  sources: [['Pickart L et al. GHK peptide as a natural modulator of multiple cellular pathways in skin regeneration. BioMed Res Int 2015', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4508379'], ['Copper peptide GHK-Cu — Wikipedia', 'https://en.wikipedia.org/wiki/Copper_peptide_GHK-Cu']],
  keywords: 'ghk-cu, ghk cu peptide, copper peptide, copper peptide serum, copper tripeptide-1',
 },
 {
  slug: 'bacteriostatic-water', name: 'Bacteriostatic water', match: /bacteriostatic|bac water/i,
  title: 'Bacteriostatic Water: What It Is and How It Differs From Sterile Water',
  description: 'Bacteriostatic water is sterile water with 0.9% benzyl alcohol. What the FDA label says, how it differs from sterile water, and storage. Sources cited.',
  lead: 'Bacteriostatic water is used in labs to dissolve freeze-dried powders. This page sums up what the official drug label says about it.',
  facts: [['What it is', 'Sterile, nonpyrogenic water with benzyl alcohol'], ['Preservative', '0.9% benzyl alcohol (9 mg/mL)'], ['pH', '5.7 (range 4.5–7.0)'], ['Vial type', 'Multi-use (can be entered more than once)'], ['Storage', '20–25 °C (room temperature)']],
  sections: [
   ['What is bacteriostatic water?', '<p>Bacteriostatic water is sterile water that contains a small amount of benzyl alcohol. The benzyl alcohol slows the growth of bacteria, which is why the vial can be entered more than once. The Hospira label on DailyMed lists 0.9% benzyl alcohol and a pH of 5.7.</p>'],
   ['Bacteriostatic water vs. sterile water', '<p>Plain sterile water has no preservative and is meant for a single use. Bacteriostatic water has the preservative and comes in a vial that can be entered more than once. The label states it is “indicated only for diluting or dissolving drugs.”</p><p>The label carries a boxed warning that it is <strong>not for use in newborns</strong>, because of the benzyl alcohol. Preservative-free sterile water is used there instead.</p>'],
   ['Storage', '<p>The label says to store it at 20 to 25 °C (68 to 77 °F). For storing freeze-dried peptides themselves, see our <a href="/peptide-storage-and-handling.html">storage and handling guide</a>.</p>'],
  ],
  sources: [['Bacteriostatic water (Hospira) — official DailyMed drug label', 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=87d6e9dc-fe3b-4593-ac9a-d7493d1959c7']],
  keywords: 'bacteriostatic water, bac water, bacteriostatic water vs sterile water, benzyl alcohol water',
 },
 {
  slug: 'thymosin-alpha-1', name: 'Thymosin Alpha-1', match: /thymosin\s*alpha|\bta-?1\b/i,
  title: 'Thymosin Alpha-1: A Research Guide (Thymalfasin)',
  description: 'Thymosin alpha-1 is a 28–amino-acid peptide first found in the thymus, sold abroad as thymalfasin. What it is, its status and what has been studied. Sources cited.',
  lead: 'Thymosin alpha-1 is a peptide first found in the thymus gland. A synthetic version, thymalfasin, is approved as a medicine in a number of countries outside the US.',
  facts: [['Length', '28 amino acids'], ['Formula', 'C129H215N33O55'], ['Molecular weight', '3108.28 Da'], ['CAS number', '62304-98-7'], ['Drug name', 'Thymalfasin (brand Zadaxin)']],
  sections: [
   ['What is thymosin alpha-1?', '<p>Thymosin alpha-1 is a 28–amino-acid peptide originally isolated from thymus tissue. The thymus is the gland where certain immune cells mature. The synthetic form is called thymalfasin.</p>'],
   ['Status', '<p>A 2020 review reports that thymalfasin is approved in more than 35 countries, mainly for hepatitis B and C. DrugBank lists it as investigational, and it is not an approved drug in the United States.</p>'],
   ['What has been studied', '<p>The 2020 review by Dominari and colleagues covers research on thymosin alpha-1 as a vaccine helper (adjuvant), and in sepsis, several cancers and HIV.</p>'],
  ],
  sources: [['Thymalfasin — DrugBank DB04900', 'https://go.drugbank.com/drugs/DB04900'], ['Dominari A et al. Thymosin alpha 1 review, 2020 (PMC7747025)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7747025/']],
  keywords: 'thymosin alpha-1, thymosin alpha 1, ta1 peptide, thymalfasin',
 },
 {
  slug: 'selank', name: 'Selank', match: /\bselank\b/i,
  title: 'Selank Peptide: A Research Guide',
  description: 'Selank is a seven–amino-acid peptide developed in Russia as an analogue of tuftsin. Its sequence, origin, status and what has been studied. Sources cited.',
  lead: 'Selank is a short synthetic peptide developed in Russia. Here is where it comes from, what has been studied, and its status.',
  facts: [['Sequence', 'Thr-Lys-Pro-Arg-Pro-Gly-Pro (TKPRPGP)'], ['Formula', 'C33H57N11O9'], ['Molar mass', '751.89 g/mol'], ['CAS number', '129954-34-3'], ['Developed by', 'Institute of Molecular Genetics, Russian Academy of Sciences']],
  sections: [
   ['What is Selank?', '<p>Selank is a synthetic version of tuftsin, a natural four–amino-acid peptide, with three extra amino acids (Pro-Gly-Pro) added to make it more stable. It was developed at the Institute of Molecular Genetics of the Russian Academy of Sciences.</p>'],
   ['What has been studied', '<p>Studies on Selank, mostly published in Russia, have looked at anxiety and memory, in clinical studies there and in rat and mouse models.</p>'],
   ['Status', '<p>Selank is available in pharmacies in Russia and Ukraine. It is not an approved drug in the United States and is sold here for laboratory research.</p>'],
  ],
  sources: [['Selank — Wikipedia', 'https://en.wikipedia.org/wiki/Selank']],
  keywords: 'selank, selank peptide, tkprpgp, selank research',
 },
 {
  slug: 'dsip', name: 'DSIP', match: /\bdsip\b|delta sleep/i,
  title: 'DSIP (Delta Sleep-Inducing Peptide): A Research Guide',
  description: 'DSIP is a nine–amino-acid peptide first described in 1977. Its sequence, history, and why researchers still call the findings mixed. Sources cited.',
  lead: 'DSIP was found in the 1970s and named for its effect on sleep in rabbits. Forty years on, the research is still mixed. Here is a plain summary.',
  facts: [['Sequence', 'Trp-Ala-Gly-Gly-Asp-Ala-Ser-Gly-Glu (WAGGDASGE)'], ['Type', 'Nonapeptide (9 amino acids)'], ['Molecular weight', 'About 850'], ['First described', '1977 (Schoenenberger and Monnier)']],
  sections: [
   ['What is DSIP?', '<p>Delta sleep-inducing peptide was isolated by the Schoenenberger–Monnier group from the blood of rabbits kept in induced sleep. Their papers describing it came out in 1977.</p>'],
   ['What has been studied', '<p>DSIP has been studied for sleep and stress responses. Reviews describe the results as contradictory. A gene for DSIP and a receptor for it have not been found, and in lab tests it breaks down in about 15 minutes.</p>'],
   ['Status', '<p>DSIP is not an approved drug. Its long-term safety has not been established. It is sold for laboratory research.</p>'],
  ],
  sources: [['Delta-sleep-inducing peptide — Wikipedia', 'https://en.wikipedia.org/wiki/Delta-sleep-inducing_peptide'], ['PubMed 6145137', 'https://pubmed.ncbi.nlm.nih.gov/6145137/']],
  keywords: 'dsip peptide, dsip, delta sleep inducing peptide',
 },
 {
  slug: '5-amino-1mq', name: '5-Amino-1MQ', match: /amino-?1mq|5-?amino/i,
  title: '5-Amino-1MQ: A Research Guide (NNMT Inhibitor)',
  description: '5-Amino-1MQ is a small molecule that blocks the NNMT enzyme. What the 2017 and 2024 mouse studies found, and what is not known. Sources cited.',
  lead: '5-Amino-1MQ is often sold next to peptides, but it is a small molecule, not a peptide. Here is what the published studies looked at.',
  facts: [['Type', 'Small molecule (methylquinolinium)'], ['Target', 'NNMT (nicotinamide N-methyltransferase)'], ['Human trials', 'None found']],
  sections: [
   ['What is 5-Amino-1MQ?', '<p>5-Amino-1MQ is a small molecule that blocks NNMT, an enzyme that is active in fat tissue. It was studied by Neelakantan and colleagues, who published the main paper in 2017.</p>'],
   ['What has been studied', '<ul><li><strong>2017, <em>Biochemical Pharmacology</em>.</strong> In fat cells grown in the lab and in mice made obese by diet, the compound reduced body weight, white fat mass and cholesterol. Food intake did not change.</li><li><strong>2024, <em>Diabetes, Obesity and Metabolism</em>.</strong> In diet-induced obese mice, researchers reported better glucose tolerance and less liver fat.</li></ul><p>These are cell and mouse studies. We found no human trials.</p>'],
   ['Status', '<p>5-Amino-1MQ is not an approved drug. It is sold for laboratory research.</p>'],
  ],
  sources: [['Neelakantan H et al. Selective and membrane-permeable small molecule inhibitors of NNMT reverse high fat diet-induced obesity in mice. Biochem Pharmacol 2017;147:141-152', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5826726'], ['Diabetes, Obesity and Metabolism 2024;26(11):5272-5282 (PubMed 39161060)', 'https://pubmed.ncbi.nlm.nih.gov/39161060/']],
  keywords: '5-amino-1mq, 5 amino 1mq, nnmt inhibitor',
 },
 {
  slug: 'nad-plus', name: 'NAD+', match: /\bnad\b|nad\+/i,
  title: 'NAD+: A Research Guide',
  description: 'NAD+ is a molecule every cell uses to make energy. What it does, what research says about NAD+ and aging, and where scientists disagree. Sources cited.',
  lead: 'NAD+ is a molecule found in every living cell. It gets a lot of attention in aging research. Here is what the science says, including where researchers disagree.',
  facts: [['Full name', 'Nicotinamide adenine dinucleotide'], ['Type', 'Coenzyme (not a peptide)'], ['Main jobs', 'Energy reactions; fuel for sirtuin, PARP and CD38 enzymes']],
  sections: [
   ['What is NAD+?', '<p>NAD+ is a coenzyme — a helper molecule that enzymes need to work. Cells use it in the reactions that turn food into energy. It is also used up by several enzyme families, including sirtuins, PARPs, CD38 and SARM1.</p>'],
   ['NAD+ and aging: what the research says', '<p>A 2023 review in <em>Endocrine Reviews</em> describes NAD+ levels falling with age in many tissues, and says early human studies show that oral precursors can raise NAD+ levels. It also notes many open questions.</p><p>Not everyone agrees. A 2021 review in <em>Nutrients</em> (Peluso and colleagues) argues that the idea that NAD+ falls with age in every tissue “is inaccurate.”</p>'],
   ['Status', '<p>NAD+ vials are sold for laboratory research.</p>'],
  ],
  sources: [['Endocrine Reviews 2023;44(6):1047-1073 (PubMed 37364580)', 'https://pubmed.ncbi.nlm.nih.gov/37364580/'], ['Peluso A et al. Nutrients 2021;14(1):101', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8747183']],
  keywords: 'nad+, nad plus, nad+ research, nad peptide',
 },
];

const EXTRA = [['/bpc-157-research-guide.html', 'BPC-157', 'The pentadecapeptide studied in tissue-repair models.'], ['/peptide-storage-and-handling.html', 'Storage and handling', 'How freeze-dried peptides are kept in the lab.']];

function slugs() { return GUIDES.map(g => g.slug) }

function productFor(g, products) {
 try { const f = seo.families(products || [], 'glow').filter(x => x.kind !== 'merch').find(x => g.match.test(x.name)); return f ? { href: '/store-next/p/' + f.slug, name: f.name, inStock: f.inStock } : null } catch { return null }
}

const STYLE = `<style>
:root{--gold:#c9a24b;--ink:#1b1b1b;--muted:#6f6a61;--cream:#faf7f1;--line:#ece5d7}
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;color:var(--ink);background:var(--cream);line-height:1.7}
main.rg{max-width:760px;margin:0 auto;padding:40px 16px 24px}
.rg .crumbs{font-size:13px;color:var(--muted);margin:0 0 18px}.rg .crumbs a{color:inherit}
.rg .eyebrow{color:#806020;font-size:12px;font-weight:700;letter-spacing:.28em;text-transform:uppercase;margin-bottom:12px}
.rg h1{font-family:'Cormorant Garamond',Georgia,serif;font-weight:700;font-size:clamp(32px,6vw,50px);line-height:1.08;margin:0 0 8px}
.rg h2{font-family:'Cormorant Garamond',Georgia,serif;font-weight:600;font-size:27px;margin:34px 0 10px}
.rg p{margin:0 0 16px;color:#2a2823}.rg .lead{font-size:19px;color:var(--muted)}
.rg ul{margin:0 0 16px 20px;padding:0}.rg li{margin:6px 0}
.rg .rule{width:56px;height:3px;background:var(--gold);margin:20px 0}
.rg table.facts{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);margin:8px 0 8px}
.rg table.facts th,.rg table.facts td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:top;font-size:15px}
.rg table.facts th{width:38%;color:var(--muted);font-weight:600}
.rg .cta{display:inline-block;background:var(--ink);color:#fff;text-decoration:none;padding:14px 28px;font-size:13px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;border-radius:2px;margin:8px 0}
.rg .src li{font-size:14px;word-break:break-word}
.rg .note{background:#fff;border:1px solid var(--line);border-left:3px solid var(--gold);padding:14px 16px;margin:20px 0}
.rg .disc{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-top:34px}
.rg .cards{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.rg .cards li{margin:0;background:#fff;border:1px solid var(--line);padding:16px}
.rg .cards a{font-family:'Cormorant Garamond',Georgia,serif;font-size:22px;font-weight:700;color:var(--ink);text-decoration:none}
.rg .cards p{font-size:14px;margin:6px 0 0;color:var(--muted)}
.rg .more a{margin-right:14px}
</style>`;

function shell({ origin, title, description, canonical, keywords, blocks, body }) {
 const img = origin + '/img/og-glow.jpg';
 return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | Glow Lab Protocols</title>
<meta name="description" content="${esc(description)}">
${keywords ? `<meta name="keywords" content="${esc(keywords)}">` : ''}
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Glow Lab Protocols">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/site-chrome.css">
${STYLE}
${blocks.map(ld).join('\n')}
</head><body>
<div class="gl-top" role="region" aria-label="Announcement">Free priority shipping on all orders over $250</div>
<div class="gl-head-wrap"><header class="gl-head"><a class="gl-brand" href="/store-next/" data-no-translate><img src="/img/glp-mark-23731985.png" alt="" width="105" height="91"><span class="gl-wm">GLOW LAB<small>PROTOCOLS</small></span></a><nav aria-label="Main"><a href="/store-next/">Store</a><a href="/research/">Research guides</a><a href="/coa.html">Lab results</a><a href="/faq.html">FAQ</a><a class="gl-shop" href="/store-next/#collection">Shop peptides</a></nav></header></div>
${body}
<footer class="site-footer"><div class="foot-grid"><div class="foot-brand"><img src="/img/glp-mark-23731985.png" alt="" width="105" height="91" loading="lazy"><p class="foot-name">GLOW LAB<small>PROTOCOLS</small></p><p>Third-party tested research peptides, shipped from Georgia.</p><p class="foot-support"><a href="mailto:support@glowglps.com">support@glowglps.com</a><br><a href="tel:+18444569522">(844) GLOWLAB · (844) 456-9522</a><br>Mon–Fri, 9 AM–5 PM ET</p></div><nav aria-label="Shop"><h2>Shop</h2><a href="/store-next/">Store</a><a href="/store-next/merch.html">Glow Merch</a><a href="/glow-loyalty.html">Glow Points</a><a href="/store-next/account">My account</a></nav><nav aria-label="Help"><h2>Help</h2><a href="/faq.html">FAQ</a><a href="/contact.html">Contact</a><a href="/coa.html">Certificates of Analysis</a><a href="/research/">Research guides</a><a href="/peptide-storage-and-handling.html">Storage &amp; handling</a></nav><nav aria-label="Company"><h2>Company</h2><a href="/about.html">About</a><a href="/affiliate.html">Affiliates</a><a href="/terms.html">Terms</a><a href="/privacy.html">Privacy</a></nav></div><div class="foot-base"><p>Research materials are not for human or animal use.</p><p>© 2026 Glow Lab Protocols</p></div></footer>
<script src="/store-next/language.js" defer></script>
</body></html>`;
}

const RECON = '<div class="note"><strong>Questions about mixing or reconstitution?</strong> We don’t give mixing or use instructions. The step-by-step guide at <a href="https://pepguide.me/reconstitution">pepguide.me/reconstitution</a> and our Skool community are the best places to ask.</div>';
const DISC = '<p class="disc">For laboratory research use only. Not for human or animal use. Not intended to diagnose, treat, cure or prevent any disease. This page summarizes published research and is not medical advice.</p>';

function crumbs(items, origin) {
 return { html: `<p class="crumbs">${items.map(([n, h], i) => i === items.length - 1 ? esc(n) : `<a href="${esc(h)}">${esc(n)}</a>`).join(' › ')}</p>`, ld: { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([n, h], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: origin + h })) } };
}

function hub({ origin, products }) {
 const canonical = origin + '/research/', c = crumbs([['Store', '/store-next/'], ['Research guides', '/research/']], origin);
 const cards = [...GUIDES.map(g => [`/research/${g.slug}`, g.name, g.lead.split('. ')[0] + '.']), ...EXTRA];
 const body = `<main class="rg">${c.html}<div class="eyebrow">Research library</div><h1>Peptide Research Guides</h1><div class="rule"></div>
<p class="lead">Plain-English summaries of what published research says about the compounds we carry. Every guide lists its sources.</p>
<ul class="cards">${cards.map(([h, n, d]) => `<li><a href="${esc(h)}">${esc(n)}</a><p>${esc(d)}</p></li>`).join('')}</ul>
<h2>How we test</h2><p>Every batch we sell is third-party tested for identity and purity. You can read the reports on our <a href="/coa.html">certificates of analysis</a> page.</p>
${RECON}${DISC}</main>`;
 const blocks = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Peptide Research Guides', url: canonical, description: 'Research summaries with sources for peptides and lab supplies.', publisher: { '@type': 'Organization', name: 'Glow Lab Protocols', url: origin }, hasPart: cards.map(([h, n]) => ({ '@type': 'Article', headline: n, url: origin + h })) }, c.ld];
 return shell({ origin, title: 'Peptide Research Guides — KPV, GHK-Cu, Selank, NAD+ and More', description: 'Plain-English research guides to KPV, GHK-Cu, thymosin alpha-1, Selank, DSIP, 5-Amino-1MQ, NAD+ and bacteriostatic water, with sources. Research use only.', canonical, keywords: 'peptide research guides, research peptides, peptide guide', blocks, body });
}

function guide(g, { origin, products }) {
 const canonical = origin + '/research/' + g.slug, prod = productFor(g, products);
 const c = crumbs([['Store', '/store-next/'], ['Research guides', '/research/'], [g.name, '/research/' + g.slug]], origin);
 const others = GUIDES.filter(x => x.slug !== g.slug);
 const body = `<main class="rg">${c.html}<div class="eyebrow">Research guide</div><h1>${esc(g.title.split(':')[0])}</h1><div class="rule"></div>
<p class="lead">${esc(g.lead)}</p>
<h2>Quick facts</h2><table class="facts"><tbody>${g.facts.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
${g.sections.map(([h, html]) => `<h2>${esc(h)}</h2>${html}`).join('\n')}
<h2>Purity and testing</h2><p>Every Glow Lab Protocols batch is third-party tested for identity and purity. See the reports on our <a href="/coa.html">certificates of analysis</a> page. Freeze-dried vials are kept cold and away from light — our <a href="/peptide-storage-and-handling.html">storage and handling guide</a> has the details.</p>
${prod ? `<a class="cta" href="${esc(prod.href)}">View ${esc(prod.name)} in the store</a>` : `<a class="cta" href="/store-next/#collection">Browse the store</a>`}
${RECON}
<h2>Sources</h2><ol class="src">${g.sources.map(([n, u]) => `<li><a href="${esc(u)}" rel="noopener">${esc(n)}</a></li>`).join('')}</ol>
<h2>More research guides</h2><p class="more">${others.map(x => `<a href="/research/${x.slug}">${esc(x.name)}</a>`).join(' ')} <a href="/bpc-157-research-guide.html">BPC-157</a></p>
${DISC}</main>`;
 const blocks = [{ '@context': 'https://schema.org', '@type': 'Article', headline: g.title, description: g.description, image: origin + '/img/og-glow.jpg', datePublished: PUBLISHED, dateModified: PUBLISHED, mainEntityOfPage: canonical, author: { '@type': 'Organization', name: 'Glow Lab Protocols', url: origin }, publisher: { '@type': 'Organization', name: 'Glow Lab Protocols', logo: { '@type': 'ImageObject', url: origin + '/img/glp-mark-23731985.png' } }, about: { '@type': 'Thing', name: g.name }, citation: g.sources.map(([n, u]) => ({ '@type': 'CreativeWork', name: n, url: u })) }, c.ld];
 return shell({ origin, title: g.title, description: g.description, canonical, keywords: g.keywords, blocks, body });
}

function render(slug, { origin = 'https://glowglps.com', products = [] } = {}) {
 if (!slug) return hub({ origin, products });
 const g = GUIDES.find(x => x.slug === slug);
 return g ? guide(g, { origin, products }) : null;
}

module.exports = { slugs, render, GUIDES };
