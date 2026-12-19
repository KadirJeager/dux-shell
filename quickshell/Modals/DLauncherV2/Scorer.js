.pragma library
.import "../../Common/SearchMatch.js" as SearchMatch

const Weights = {
    genericPrefix: 800,
    generic: 400,
    id: 350,
    frecency: 2000,
    typeBonus: {
        app: 1000,
        plugin: 900,
        setting: 850,
        clipboard: 825,
        file: 800,
        action: 600
    }
};

let preparedNames = Object.create(null);
let preparedNameCount = 0;
const maxPreparedNames = 8192;
const maxPreparedCharacters = 256 * 1024;
let preparedCharacters = 0;

function clearPreparedNames() {
    preparedNames = Object.create(null);
    preparedNameCount = 0;
    preparedCharacters = 0;
}

function preparedName(item) {
    const name = String(item.name || "");
    let prepared = preparedNames[name];
    if (prepared)
        return prepared;
    prepared = SearchMatch.prepareText(name);
    if (name.length > maxPreparedCharacters)
        return prepared;
    if (preparedNameCount >= maxPreparedNames || preparedCharacters + name.length > maxPreparedCharacters)
        clearPreparedNames();
    preparedNames[name] = prepared;
    preparedNameCount++;
    preparedCharacters += name.length;
    return prepared;
}

// A keyword substring scores 150 (500 * 0.3), the least a typed query must
// score to surface a launcher action (excluding weak fuzzy/typo noise).
const minActionScore = 150;
// Short 1-2 character prefixes ("wi", "bl") must never promote actions over apps.
const minActionPromoteLength = 3;

// Accepts a raw query or one SearchMatch.prepareQuery already prepared, so callers
// that score many rows prepare it once.
function prepareQuery(query) {
    if (query !== null && typeof query === "object")
        return query;
    return SearchMatch.prepareQuery(query);
}

function textScore(item, query) {
    query = prepareQuery(query);
    if (!query.lower)
        return 0;

    var q = query.lower;
    var best = SearchMatch.textScore(preparedName(item), query);

    // An action's subtitle is its live state ("On", "Active"), not searchable text.
    if (best === 0 && item.subtitle && item.type !== "action")
        best = SearchMatch.lexicalScore(SearchMatch.prepareText(item.subtitle), query) * 0.5;

    // For actions, let strong keyword matches (e.g. exact "wifi" for "Wi-Fi")
    // beat a weak fuzzy/typo hit on the display title.
    var checkKeywords = best === 0 || (item.type === "action" && best < SearchMatch.Tier.substring);
    if (checkKeywords && item.keywords) {
        for (var i = 0; i < item.keywords.length; i++) {
            var keywordScore = SearchMatch.lexicalScore(SearchMatch.prepareText(item.keywords[i]), query) * 0.3;
            if (keywordScore > best)
                best = keywordScore;
            if (item.type !== "action" && keywordScore > 0)
                break;
        }
    }

    if (best === 0 && item.data && item.data.genericName) {
        var genericLower = item.data.genericName.toLowerCase();
        if (genericLower.startsWith(q))
            best = Weights.genericPrefix;
        else if (genericLower.includes(q))
            best = Weights.generic;
    }

    if (best === 0 && item.id && item.type === "app") {
        var id = item.id.toLowerCase().replace(/\.desktop$/, "");
        if (id.includes(q)) {
            best = Weights.id;
        }
    }

    return best;
}

function bestTextScore(items, query) {
    query = prepareQuery(query);
    var best = 0;
    for (var i = 0; i < items.length; i++)
        best = Math.max(best, textScore(items[i], query));
    return best;
}

// Promote the actions section above apps only on an unambiguous, non-short query
// where the best action strictly outscores every matching app.
function actionsConfident(actionItems, rivalScore, query) {
    query = prepareQuery(query);
    if (!actionItems || actionItems.length === 0 || query.lower.length < minActionPromoteLength)
        return false;
    var top = bestTextScore(actionItems, query);
    return top >= SearchMatch.Tier.wordStart && top > rivalScore;
}

function score(item, query, frecencyData) {
    var typeBonus = Weights.typeBonus[item.type] || 0;

    if (!query.lower) {
        var usageCount = frecencyData ? frecencyData.usageCount : 0;
        return typeBonus + (usageCount * 100);
    }

    var matched = textScore(item, query);
    if (matched === 0)
        return 0;

    var usageBonus = frecencyData ? Math.min(frecencyData.usageCount * 50, Weights.frecency) : 0;

    return matched + usageBonus + typeBonus;
}

function scoreItems(items, query, getFrecencyFn) {
    var scored = [];
    var preparedQuery = SearchMatch.prepareQuery(query);

    for (var i = 0; i < items.length; i++) {
        var item = items[i];
        var itemScore;

        if (item._preScored !== undefined && (query || item._preScored > 900)) {
            itemScore = item._preScored;
        } else {
            var frecencyData = getFrecencyFn ? getFrecencyFn(item) : null;
            itemScore = score(item, preparedQuery, frecencyData);
        }

        if (itemScore > 0 || !query || query.length === 0) {
            scored.push({
                item: item,
                score: itemScore,
                order: scored.length
            });
        }
    }

    scored.sort(function (a, b) {
        if (a.score !== b.score)
            return b.score - a.score;
        return a.order - b.order;
    });

    return scored;
}

function groupBySection(scoredItems, sectionOrder, sortAlphabetically, maxPerSection) {
    var sections = {};
    var result = [];
    var limit = maxPerSection || 50;

    for (var i = 0; i < sectionOrder.length; i++) {
        var sectionId = sectionOrder[i].id;
        sections[sectionId] = {
            id: sectionId,
            title: sectionOrder[i].title,
            icon: sectionOrder[i].icon,
            priority: sectionOrder[i].priority,
            items: [],
            collapsed: false,
            flatStartIndex: 0
        };
    }

    for (var i = 0; i < scoredItems.length; i++) {
        var scoredItem = scoredItems[i];
        var item = scoredItem.item;
        var sectionId = item.section || "apps";

        if (sections[sectionId] && sections[sectionId].items.length < limit) {
            sections[sectionId].items.push(item);
        } else if (sections["apps"] && sections["apps"].items.length < limit) {
            sections["apps"].items.push(item);
        }
    }

    for (var i = 0; i < sectionOrder.length; i++) {
        var section = sections[sectionOrder[i].id];
        if (section && section.items.length > 0) {
            if (sortAlphabetically && section.id === "apps") {
                section.items.sort(function (a, b) {
                    return (a.name || "").localeCompare(b.name || "");
                });
            }
            result.push(section);
        }
    }

    return result;
}

function flattenSections(sections) {
    var flat = [];
    flat._sectionBounds = null;
    var bounds = {};

    for (var i = 0; i < sections.length; i++) {
        var section = sections[i];

        flat.push({
            isHeader: true,
            section: section,
            sectionId: section.id,
            sectionIndex: i
        });

        var itemStart = flat.length;
        section.flatStartIndex = itemStart;

        if (!section.collapsed) {
            for (var j = 0; j < section.items.length; j++) {
                flat.push({
                    isHeader: false,
                    item: section.items[j],
                    sectionId: section.id,
                    sectionIndex: i,
                    indexInSection: j
                });
            }
        }

        var itemEnd = flat.length - 1;
        var itemCount = flat.length - itemStart;
        if (itemCount > 0) {
            bounds[section.id] = {
                start: itemStart,
                end: itemEnd,
                count: itemCount
            };
        }
    }

    flat._sectionBounds = bounds;
    return flat;
}
