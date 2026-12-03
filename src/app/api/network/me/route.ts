/**
 * The signed-in teacher's side of the network.
 *   GET    followed schools, job alerts, school invitations, recommendations, groups
 *   PUT    { followed, subjects, city }   job alerts
 *   POST   { action: 'follow' | 'unfollow', school_id }
 *          { action: 'recommendation', id, decision: 'shown' | 'declined' }
 */
import { NextRequest } from 'next/server';
import { decideRecommendation, myGroups, myRecommendations } from '@/lib/network/community';
import { passedCourses } from '@/lib/network/courses';
import { alertPref, myFollows, saveAlertPref, setFollow, whatsappAlertsOn } from '@/lib/network/schools';
import { myInvites } from '@/lib/network/talent';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withNetwork, type Stores } from '../_shared';

async function view({ net, teachers, pages }: Stores, teacherId: string) {
  const pref = await alertPref(net, teacherId);
  return {
    follows: await myFollows(net, teacherId),
    alerts: { followed: pref.followed, subjects: pref.subjects, city: pref.city, whatsapp: !!pref.whatsapp, whatsapp_available: whatsappAlertsOn() },
    invites: await myInvites(net, teacherId),
    recommendations: await myRecommendations(net, teachers, pages, teacherId),
    groups: await myGroups(net, teacherId),
    courses: await passedCourses(net, teacherId),
  };
}

export async function GET(req: NextRequest) {
  return withNetwork(async (s) => {
    const teacher = await requireTeacher(req, s.teachers);
    return json(await view(s, teacher.id));
  });
}

export async function PUT(req: NextRequest) {
  return withNetwork(async (s) => {
    limit(req, 'alerts', 30, 15 * 60_000);
    const teacher = await requireTeacher(req, s.teachers);
    await saveAlertPref(s.net, teacher, await readBody(req));
    return json(await view(s, teacher.id));
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async (s) => {
    limit(req, 'me', 120, 15 * 60_000);
    const teacher = await requireTeacher(req, s.teachers);
    const body = await readBody(req);
    if (body.action === 'follow' || body.action === 'unfollow') {
      await setFollow(s.net, teacher, body.school_id, body.action === 'follow');
      return json({ ok: true, following: body.action === 'follow' });
    }
    if (body.action === 'recommendation') {
      await decideRecommendation(s.net, teacher, body.id, body.decision);
      return json(await view(s, teacher.id));
    }
    throw new ApiError(400, 'Unknown action.');
  });
}
