// Our own example programs. None is copied from an exam paper.
export const EXAMPLES = [
  {
    name: "Print A, C, E",
    source: `        LDM #65
        STO letter
loop:   LDD letter
        OUT
        ADD gap
        STO letter
        LDD count
        INC ACC
        STO count
        CMP #3
        JPN loop
        END
letter: 0
count:  0
gap:    2`,
  },
  {
    name: "Add up a list with IX",
    source: `        LDR #0
loop:   LDX list
        ADD total
        STO total
        INC IX
        LDD count
        DEC ACC
        STO count
        CMP #0
        JPN loop
        LDD total
        OUT
        END
count:  3
total:  0
list:   20
        25
        30`,
  },
  {
    name: "Key in a capital, print it in lower case",
    source: `        IN
        OR B00100000
        OUT
        END`,
  },
  {
    name: "Follow a pointer (LDI)",
    source: `        LDI pointer
        OUT
        LDD pointer
        INC ACC
        STO pointer
        LDI pointer
        OUT
        END
pointer: 109
        72
        73`,
  },
];
