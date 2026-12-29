const watchPrefs = (() => {
  const regions = "AL DZ AD AO AG AR AU AT AZ BS BH BB BY BE BZ BM BO BA BR BG BF CM CA CV TD CL CO CR HR CU CY CZ CI CD DK DO EC EG SV GQ EE FJ FI FR GF PF DE GH GI GR GP GT GG GY HN HK HU IS IN ID IQ IE IL IT JM JP JO KE XK KW LV LB LY LI LT LU MK MG MW MY ML MT MU MX MD MC ME MA MZ NL NZ NI NE NG NO OM PK PS PA PG PY PE PH PL PT QA RO RU SM SA SN RS SC SG SK SI ZA KR ES LC SE CH TW TZ TH TT TN TR TC UG UA AE GB US UY VA VE YE ZM ZW".split(" ");
  const country = new Intl.DisplayNames(["en"], { type: "region" });
  const services = ["Amazon Prime Video", "Amazon Video", "Apple TV", "Apple TV Store", "BINGE", "BritBox", "Disney+", "HBO Max", "Hulu", "Netflix", "Paramount+", "Peacock", "SBS On Demand", "Stan", "YouTube"];
  const defaults = { region: "", favorites: {}, placement: "left" };
  function key(name) {
    const base = name.toLowerCase().trim();
    return ({ "prime video": "amazon prime video", "amazon prime": "amazon prime video", "apple tv+": "apple tv" })[base] || base;
  }
  return { regions, country, services, defaults, key };
})();
