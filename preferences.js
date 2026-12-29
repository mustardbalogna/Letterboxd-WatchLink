const watchPrefs = (() => {
  const regions = "AL DZ AD AO AG AR AU AT AZ BS BH BB BY BE BZ BM BO BA BR BG BF CM CA CV TD CL CO CR HR CU CY CZ CI CD DK DO EC EG SV GQ EE FJ FI FR GF PF DE GH GI GR GP GT GG GY HN HK HU IS IN ID IQ IE IL IT JM JP JO KE XK KW LV LB LY LI LT LU MK MG MW MY ML MT MU MX MD MC ME MA MZ NL NZ NI NE NG NO OM PK PS PA PG PY PE PH PL PT QA RO RU SM SA SN RS SC SG SK SI ZA KR ES LC SE CH TW TZ TH TT TN TR TC UG UA AE GB US UY VA VE YE ZM ZW".split(" ");
  // Letterboxd's full listings use ISO 3166 alpha-3 codes ("-": Letterboxd has no listings for Guadeloupe or Kosovo).
  const alpha3 = new Map("ALB DZA AND AGO ATG ARG AUS AUT AZE BHS BHR BRB BLR BEL BLZ BMU BOL BIH BRA BGR BFA CMR CAN CPV TCD CHL COL CRI HRV CUB CYP CZE CIV COD DNK DOM ECU EGY SLV GNQ EST FJI FIN FRA GUF PYF DEU GHA GIB GRC - GTM GGY GUY HND HKG HUN ISL IND IDN IRQ IRL ISR ITA JAM JPN JOR KEN - KWT LVA LBN LBY LIE LTU LUX MKD MDG MWI MYS MLI MLT MUS MEX MDA MCO MNE MAR MOZ NLD NZL NIC NER NGA NOR OMN PAK PSE PAN PNG PRY PER PHL POL PRT QAT ROU RUS SMR SAU SEN SRB SYC SGP SVK SVN ZAF KOR ESP LCA SWE CHE TWN TZA THA TTO TUN TUR TCA UGA UKR ARE GBR USA URY VAT VEN YEM ZMB ZWE"
    .split(" ").map((code, i) => [regions[i], code]).filter(([, code]) => code !== "-"));
  const country = new Intl.DisplayNames(["en"], { type: "region" });
  const services = ["Amazon Prime Video", "Apple TV", "Apple TV Store", "BINGE", "BritBox", "Crunchyroll", "Disney+", "HBO Max", "Hulu", "Netflix", "Paramount+", "Peacock", "SBS On Demand", "Stan", "YouTube"];
  const defaults = { region: "", favorites: {}, placement: "left" };
  // An ad-supported tier ("Netflix Standard with Ads") is the same service; the user's plan decides about ads.
  const plain = name => name.replace(/\s+(?:(?:basic|standard)\s+)?with\s+ads$/i, "").trim();
  function key(name) {
    const base = plain(name).toLowerCase();
    return ({
      "prime video": "amazon prime video", "amazon prime": "amazon prime video", "amazon video": "amazon prime video", "apple tv+": "apple tv"
    })[base] || base;
  }
  // Add-on channels sold through Amazon ("HBO Max Amazon Channel") use the Amazon Prime Video logo.
  function brand(name) {
    return /\bamazon channel$/i.test(name.trim()) ? "amazon prime video" : key(name);
  }
  // Fixed logos where listings use different artwork for the same service (ad tiers, add-on channels).
  const logos = new Map([
    ["amazon prime video", "https://image.tmdb.org/t/p/w92/hZcSuXWwGHuXFqlxbDa4Vg4ry3S.png"],
    ["netflix", "https://image.tmdb.org/t/p/w92/gkBLKY6aHLKHmlyUlZW21l6hW4X.png"]
  ]);
  return { regions, alpha3, country, services, defaults, key, plain, brand, logos };
})();
