-- Orario contrattuale come unica fonte per Room Planning (CEO, 29/11/2026): ore settimanali e giorni settimanali c'erano già nel
-- contratto di lavoro; si aggiunge il massimo di ore al giorno, che prima si scriveva solo in Room.
ALTER TABLE employments ADD COLUMN IF NOT EXISTS max_daily_hours NUMERIC(4,1) CHECK (max_daily_hours BETWEEN 1 AND 13);
