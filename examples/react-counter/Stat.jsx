export default function Stat({ label, value }) {
  return (
    <p className="stat">
      <span>{label}</span>
      <b id="count">{value}</b>
    </p>
  );
}
