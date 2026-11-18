import { useState } from 'react';
import Stat from './Stat.jsx';
import './App.css';

export default function App() {
  const [count, setCount] = useState(0);
  return (
    <main>
      <h1>Counter</h1>
      <Stat label="Clicks" value={count} />
      <button onClick={() => setCount(count + 1)}>Add one</button>
    </main>
  );
}
