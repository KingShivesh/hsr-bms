"""Count unchanged Closing code's database work using disposable synthetic data."""

import argparse
from contextlib import ExitStack
from datetime import datetime
import json
import os
from pathlib import Path
import secrets
import sys
import tempfile
import time
from unittest.mock import patch


parser = argparse.ArgumentParser()
parser.add_argument('--backend', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
BACKEND = args.backend.resolve()
OUT = args.output.resolve()
if not (BACKEND / 'routers/reports.py').is_file():
    raise SystemExit('Expected a local backend source directory')

with tempfile.TemporaryDirectory(prefix='hsr-closing-profile-') as temporary, ExitStack() as clock:
    database_path = Path(temporary) / 'synthetic.sqlite'
    os.environ['DATABASE_URL'] = f'sqlite:///{database_path}'
    os.environ['SECRET_KEY'] = secrets.token_hex(32)
    os.environ['APP_ENV'] = 'local-diagnostic'
    os.environ.pop('RENDER', None)
    sys.path.insert(0, str(BACKEND))

    from sqlalchemy import event
    from fastapi.security import HTTPAuthorizationCredentials
    import models
    from database import Base, SessionLocal, engine, get_mutation_db
    from deps import create_token, get_current_claims
    from hsr_config import format_ist_now
    from report_scope import ReportScope
    from routers import reports
    from hsr_config import IST_TZ

    fixed = datetime(2026, 12, 26, 12)
    clock.enter_context(patch('hsr_config.get_ist_now', return_value=fixed))
    clock.enter_context(patch('routers.reports.get_ist_now', return_value=fixed))
    clock.enter_context(patch('time.time', return_value=fixed.replace(tzinfo=IST_TZ).timestamp()))

    assert engine.url.get_backend_name() == 'sqlite'
    assert Path(engine.url.database).resolve() == database_path.resolve()
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        db.add(models.Settings(id=1, username='qa-profile-owner',
                               password='not-used-by-this-diagnostic',
                               staff_username='qa-profile-staff',
                               staff_password='not-used-by-this-diagnostic'))
        db.add(models.SecurityControl(manager_pin_hash='', require_pin_for_resets=False,
                                      alert_unbilled_minutes=10))
        db.commit()
    token = create_token('qa-profile-owner', auth_version=0)
    credentials = HTTPAuthorizationCredentials(scheme='Bearer', credentials=token)
    active_statements = None

    @event.listens_for(engine, 'before_cursor_execute')
    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        if active_statements is not None:
            active_statements.append(statement)

    results = []
    for fixture in ('empty-business-day', '26-synthetic-cash-receipts'):
        if fixture == '26-synthetic-cash-receipts':
            with SessionLocal() as db:
                for number in range(26):
                    row = models.Transaction(date=format_ist_now(), ts=time.time() * 1000,
                        table_id='T1', customer_name=f'QA synthetic {number}',
                        duration=60, play_charge=320, food_charge=0, total=320,
                        payment_method='Cash', payment_status='paid', gst_amt=0,
                        food_json='[]')
                    db.add(row)
                    db.flush()
                    db.add(models.Payment(transaction_id=row.id, method='Cash', amount=320,
                                           created_at=time.time() * 1000))
                db.commit()
        for path in ('/reports/closing-report', '/reports/closing-insights'):
            active_statements = []
            claims = get_current_claims(credentials)
            assert claims['role'] == 'admin'
            with SessionLocal() as db:
                if path.endswith('closing-report'):
                    get_mutation_db(db)
                    response = reports.closing_report(db=db, day='')
                else:
                    response = reports.closing_insights(db=db, scope=ReportScope(), period='today')
                assert isinstance(response, dict)
            captured = active_statements
            active_statements = None
            forbidden = [s for s in captured if s.lstrip().upper().startswith(
                ('INSERT', 'UPDATE', 'DELETE', 'ALTER', 'CREATE', 'DROP'))]
            assert not forbidden, 'Unexpected write during read profiling'
            selects = [s for s in captured if s.lstrip().upper().startswith('SELECT')]
            results.append({'fixture': fixture, 'path': path,
                'response': response,
                'selectCountIncludingAuth': len(selects),
                'otherStatements': [s for s in captured if s not in selects],
                'sql': selects,
                'duplicateExactSelects': [{'sql': sql, 'count': selects.count(sql)}
                    for sql in dict.fromkeys(selects) if selects.count(sql) > 1],
                'unexpectedWrites': len(forbidden)})
    engine.dispose()
    output = {'scope': 'Synthetic temporary SQLite only, no production connection, data or secrets. '
        'Direct unchanged handler calls plus real auth-claims verification; not HTTP or PostgreSQL latency. '
        'Main app/startup/background tasks were never imported or started.',
        'postgresDifference': 'Production adds transaction-local timeout setup and an advisory lock '
        'for closing-report; connection pre-ping, pooling and lock wait are not measured here.',
        'results': results, 'temporaryDatabaseCleanup': 'TemporaryDirectory removes local database on exit'}
    OUT.write_text(json.dumps(output, indent=2))
    print(json.dumps([{k: v for k, v in row.items() if k not in ('sql', 'duplicateExactSelects', 'response')}
                      for row in results], indent=2))
