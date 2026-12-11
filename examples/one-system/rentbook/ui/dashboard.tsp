/** Level 1: the landlord's dashboard, one JSX screen: this month's payments drawn by the GPU, and who owes. */
function Dashboard(props: DashboardProps) {
    let late = useQuery(() => findLate(props.leases, today()));
    <main className="dashboard">
        <h1>{props.month.name}</h1>
        <DailyChart payments={props.payments} days={props.month.days} />
        <ul className="late">
            {[<LateRow late={overdue} /> for overdue in late]}
        </ul>
    </main>
}

/** The month's payments as bars, one a day, bucketed on the GPU. */
function DailyChart(props: DailyChartProps) {
    let canvas = useCanvas(surface => drawDaily(
        surface.gpu,
        props.payments,
        props.days,
        surface.texture,
    ));
    <canvas ref={canvas} width={720} height={160} />
}

/** One tenant who owes: name, unit, amount, and a button to send the notice now. */
function LateRow(props: LateRowProps) {
    let l = props.late;
    <li>
        <b>{l.tenant.name}</b> {l.lease.unit}: {money(l.owed)}
        <button onClick={() => sendLateNotice(props.late)}>Send notice</button>
    </li>
}

/* Each component's props are a record: JSX attributes fill its fields. */
record DashboardProps(month: Month, leases: list[Lease], payments: list[Payment]);
record DailyChartProps(payments: list[Payment], days: u8);
record LateRowProps(late: Late);
