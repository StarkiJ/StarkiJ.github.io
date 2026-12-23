// Computer orders recorded on d51c325. Pin the opponents only for tests of
// engine timing and UI feedback. Live strategy tests use ai.decide directly.
function orders(side, moves) {
    return moves.map(([tick, [from, to], ratio = 50]) => ({
        action: "send", side, tick, sequence: 0, from, to, ratio
    }));
}

const supply = orders("orange", [[30, "GE"], [90, "ED"], [150, "DC"], [210, "GF"], [270, "ED", 75]]);
const three = [
    ...orders("orange", [[30, "GE"], [90, "GF"], [150, "ED", 75], [210, "GE"], [270, "FC", 75],
        [330, "GE"], [390, "DC"], [450, "FD"], [510, "GE"]]),
    ...orders("purple", [[30, "DB", 75], [90, "DC"], [150, "BA", 75], [210, "CA", 75],
        [330, "AC"], [390, "AC"]])
];
const four = [
    ...orders("orange", [[30, "GE"], [90, "ED"], [150, "ED", 75], [210, "ED"], [270, "GF", 75],
        [330, "GE"], [390, "ED", 75], [450, "GE"], [510, "ED", 75]]),
    ...orders("purple", [[30, "BD"], [90, "BD"], [150, "BD", 75], [210, "BD"], [330, "BA", 75], [450, "BD", 75]]),
    ...orders("rose", [[30, "FD"], [90, "FD"], [210, "FD"]])
];

const easy = orders("orange", [[90, "GE"], [210, "ED"], [330, "GF"], [450, "GE"], [570, "EB", 75],
    [690, "EB"], [810, "GF", 75], [930, "GF", 75], [1050, "EB", 75]]);
const custom = orders("orange", [[360, "GE"], [600, "GF"], [1080, "GF"], [1320, "FG", 75]]);
const hard = orders("orange", [[30, "GE"], [60, "GF"], [90, "EB", 75], [120, "GF", 75], [150, "FD", 75],
    [270, "BD"], [300, "GF", 75], [360, "BA", 75], [540, "FD", 75], [600, "GF", 75]]);

module.exports = { supply, three, four, easy, custom, hard };
