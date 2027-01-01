/* Facts that change with time, each with where it came from. Read on 1 January 2027. */

/* What a rise in crude usually does to a business, from how the business earns money. Reasoning, not measurement.
   rise: "hurts", "helps" or "mixed". Membership of Bank Nifty changes twice a year, so check it with the exchange. */
const c = (list) => list.split(", ").map((x) => { const [id, name] = x.split("="); return { id: "NSE:" + id, name }; });
export const EXPOSURES = [
  { id: "banks", name: "Bank Nifty banks", rise: "hurts", why: "The link is indirect: costlier crude can lift inflation and weaken the rupee, which can keep interest rates high and lead foreign funds to sell large, easily traded shares such as banks.", companies: c("HDFCBANK=HDFC Bank, ICICIBANK=ICICI Bank, SBIN=State Bank of India, AXISBANK=Axis Bank, KOTAKBANK=Kotak Mahindra Bank, INDUSINDBK=IndusInd Bank, BANKBARODA=Bank of Baroda, PNB=Punjab National Bank, FEDERALBNK=Federal Bank, IDFCFIRSTB=IDFC First Bank, AUBANK=AU Small Finance Bank, CANBK=Canara Bank, UNIONBANK=Union Bank of India, YESBANK=Yes Bank") },
  { id: "marketing", name: "Oil marketing", rise: "hurts", why: "They buy crude at world prices, and pump prices in India often stay unchanged for months. The gap comes out of their margin.", companies: c("IOC=Indian Oil, BPCL=Bharat Petroleum, HINDPETRO=Hindustan Petroleum") },
  { id: "producers", name: "Oil and gas producers", rise: "helps", why: "They sell crude at prices linked to the world price. A windfall tax can take part of the gain.", companies: c("ONGC=ONGC, OIL=Oil India") },
  { id: "refiners", name: "Refiners and energy groups", rise: "mixed", why: "Profit depends on the gap between fuel and crude prices, not on crude alone. Stock bought earlier gains value, costlier fuel cuts demand.", companies: c("RELIANCE=Reliance Industries, MRPL=Mangalore Refinery, CHENNPETRO=Chennai Petroleum") },
  { id: "airlines", name: "Airlines", rise: "hurts", why: "Jet fuel is among their largest costs, and it is priced in dollars.", companies: c("INDIGO=InterGlobe Aviation") },
  { id: "paints", name: "Paints", rise: "hurts", why: "Solvents, resins and other paint materials are made from petroleum.", companies: c("ASIANPAINT=Asian Paints, BERGEPAINT=Berger Paints, KANSAINER=Kansai Nerolac, INDIGOPNTS=Indigo Paints, JSWDULUX=JSW Dulux") },
  { id: "tyres", name: "Tyres", rise: "hurts", why: "Synthetic rubber and carbon black are made from petroleum.", companies: c("MRF=MRF, APOLLOTYRE=Apollo Tyres, CEATLTD=CEAT, JKTYRE=JK Tyre, BALKRISIND=Balkrishna Industries") },
  { id: "plastics", name: "Plastics and pipes", rise: "hurts", why: "PVC and other polymers follow crude with a delay. Stock in hand can gain at first.", companies: c("SUPREMEIND=Supreme Industries, ASTRAL=Astral, FINPIPE=Finolex Industries") },
  { id: "lubricants", name: "Lubricants", rise: "hurts", why: "Base oil, their main material, comes from refining crude.", companies: c("CASTROLIND=Castrol India, GULFOILLUB=Gulf Oil Lubricants") },
  { id: "gas", name: "Natural gas", rise: "hurts", why: "Many imported gas contracts follow the crude price, and gas from Qatar passes the Strait of Hormuz.", companies: c("PETRONET=Petronet LNG, GAIL=GAIL, IGL=Indraprastha Gas, MGL=Mahanagar Gas") },
  { id: "shipping", name: "Shipping", rise: "mixed", why: "Longer routes around a conflict can raise freight rates. Fuel, insurance and danger to ships raise costs.", companies: c("SCI=Shipping Corporation of India, GESHIP=Great Eastern Shipping") },
  { id: "defence", name: "Defence", rise: "mixed", why: "Crude itself matters little. War news can move these shares through expected orders.", companies: c("HAL=Hindustan Aeronautics, BEL=Bharat Electronics") },
];

/* Studies by staff of the Reserve Bank of India. They give their authors' views, not the bank's. */
export const STUDIES = {
  inflation: { per10Pct: 0.2, name: "RBI Bulletin, July 2025", title: "Revisiting the Oil Price and Inflation Nexus in India", url: "https://www.rbi.org.in/Scripts/BS_ViewBulletin.aspx?Id=23516", says: "A 10% rise in world crude could raise inflation by about 0.20 percentage points. Quarterly data, 2009-10 to 2023-24." },
  account: { per10Usd: 0.43, billPer10Usd: 12.5e9, name: "RBI Mint Street Memo 17, January 2019", title: "The Impact of Crude Price Shock on India's Current Account Deficit, Inflation and Fiscal Deficit", url: "https://www.rbi.org.in/Scripts/MSM_Mintstreetmemos17.aspx", says: "A rise of $10 a barrel widens the current account deficit by about $12.5 billion, or 0.43% of GDP. Based on the economy of that time." },
};

/* Whole words; * at the end matches a beginning. Headlines are in English. */
export const TOPICS = {
  list: [
    { id: "houthi", name: "Houthis and the Red Sea", words: ["houthi*", "red sea", "bab el mandeb", "bab al mandab", "bab al mandeb", "yemen*", "yanbu", "jazan"] },
    { id: "hormuz", name: "Iran and the Strait of Hormuz", words: ["hormuz", "iran*", "irgc", "tehran"] },
    { id: "supply", name: "Oil supply", words: ["opec*", "crude", "brent", "oil price*", "oil supply", "oil export*", "tanker*", "refiner*", "aramco"] },
    { id: "sanctions", name: "Sanctions", words: ["sanction*", "embargo*"] },
  ],
  trouble: ["attack*", "strike*", "struck", "missile*", "drone*", "blockade*", "explosion*", "blast*", "seize*", "war", "hit", "threat*", "escalat*", "shut*", "halt*", "kill*", "mine", "mines", "fire", "closure", "surge*", "jump*", "evacuat*", "warn*"],
  easing: ["nothing imminent", "not imminent", "no imminent", "no attacks", "denies", "denied", "ceasefire*", "truce", "peace", "deal", "agreement", "agree*", "talks", "reopen*", "resume*", "lift*", "ease*", "easing", "fall*", "fell", "drop*", "exempt*", "restor*", "calm*"],
};

/* Where each series comes from, and how late it is. */
export const SOURCES = [
  { name: "US Energy Information Administration", what: "Brent spot price, daily, and its Today in Energy articles", url: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=RBRTE&f=D", terms: "Public domain", delay: "Released about once a week, so it can be up to about ten days old" },
  { name: "US Federal Reserve, H.10", what: "Rupees for one US dollar, daily", url: "https://www.federalreserve.gov/releases/h10/hist/dat00_in.htm", terms: "US government release", delay: "Released weekly" },
  { name: "OECD, through FRED", what: "Share prices in India, monthly index, 2015 = 100", url: "https://fred.stlouisfed.org/series/SPASTT01INM661N", terms: "Credit to the OECD", delay: "One to two months. Refreshed by hand here" },
  { name: "GDELT Project", what: "Headlines and links from news sites worldwide", url: "https://www.gdeltproject.org/", terms: "Free for any use with a citation and link", delay: "Minutes to hours. The service limits how often it can be asked" },
];
