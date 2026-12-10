// The sample study set (new version, 10 Dec 2026): shown while a student's first file is being read, so
// there is something to try at once. Written for the app (no copied text); costs nothing to show.

export const SAMPLE_TITLE = "Supply and demand";

export const SAMPLE_NOTES = `## Supply and demand: revision notes

### Demand
- **Demand** is how much of a good buyers are willing and able to buy at each price.
- **Law of demand:** when the price rises, the quantity demanded falls (other things equal). The demand curve slopes down.
- A change in price moves you **along** the curve. A change in income, tastes, or the price of related goods **shifts** the whole curve.

### Supply
- **Supply** is how much sellers are willing to offer at each price.
- **Law of supply:** a higher price leads to a larger quantity supplied. The supply curve slopes up.
- Costs of production, technology and the number of sellers **shift** the supply curve.

### Equilibrium
- The **equilibrium price** is where quantity demanded equals quantity supplied: the curves cross.
- Above it there is a **surplus** (more offered than bought), which pushes the price down.
- Below it there is a **shortage** (more wanted than offered), which pushes the price up.`;

export const SAMPLE_CARDS = [
  { front: "What does the law of demand say?", back: "When the price of a good rises, the quantity demanded falls, other things being equal.", pages: [] },
  { front: "Movement along the demand curve vs a shift: what causes each?", back: "A change in the good's own price moves along the curve; a change in income, tastes or related prices shifts the curve.", pages: [] },
  { front: "What is the equilibrium price?", back: "The price at which quantity demanded equals quantity supplied, where the two curves cross.", pages: [] },
  { front: "What happens when the price is above equilibrium?", back: "A surplus: sellers offer more than buyers want, so the price tends to fall.", pages: [] },
];

export const SAMPLE_QUIZ = [
  {
    question: "The price of bread rises. What happens to the quantity of bread demanded?",
    options: ["It rises", "It falls", "It stays the same", "The demand curve shifts right"],
    answer: 1,
    explanation: "By the law of demand, a higher price means a lower quantity demanded: a movement along the curve, not a shift.",
    pages: [],
  },
  {
    question: "A new machine halves the cost of making phones. What happens to the supply of phones?",
    options: ["Supply shifts left", "Nothing changes", "Supply shifts right", "Demand shifts left"],
    answer: 2,
    explanation: "Lower production costs mean sellers offer more at every price, so the supply curve shifts right.",
    pages: [],
  },
  {
    question: "At the current price, buyers want 500 units but sellers offer 300. What is this, and what happens next?",
    options: ["A surplus; the price falls", "A shortage; the price rises", "Equilibrium; nothing changes", "A shortage; the price falls"],
    answer: 1,
    explanation: "More is wanted than offered, which is a shortage; competition among buyers pushes the price up toward equilibrium.",
    pages: [],
  },
];
